use std::net::{Ipv4Addr, SocketAddr};
use std::pin::Pin;
use std::time::Duration;

use async_trait::async_trait;
use open_robot_app::{AppError, PairingPort};
use open_robot_domain::RobotPassword;
use openssl::ssl::Ssl;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::{Instant, sleep, timeout};
use tokio_openssl::SslStream;

use crate::tls::roomba_tls_connector;

const PASSWORD_PORT: u16 = 8883;
const PASSWORD_REQUEST: [u8; 7] = [0xf0, 0x05, 0xef, 0xcc, 0x3b, 0x29, 0x00];
const PASSWORD_MAGIC: [u8; 5] = [0xef, 0xcc, 0x3b, 0x29, 0x00];
const REFUSED_REPLY: [u8; 7] = [0xf0, 0x05, 0xef, 0xcc, 0x3b, 0x29, 0x03];
/// Roomba replies with a 7-byte header then ~30 bytes of password (often 37 total).
const MIN_PASSWORD_PACKET: usize = 8;
const TARGET_PASSWORD_PACKET: usize = 37;
const PAIRING_TIMEOUT: Duration = Duration::from_secs(45);
const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(5);
const ATTEMPT_PAUSE: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Copy)]
pub struct TlsPasswordClient;

#[async_trait]
impl PairingPort for TlsPasswordClient {
    async fn retrieve_password(&self, address: Ipv4Addr) -> Result<RobotPassword, AppError> {
        tracing::info!(%address, "pairing started");
        keep_asking(|| ask_once(SocketAddr::from((address, PASSWORD_PORT)))).await
    }
}

/// Asks until the person has held HOME long enough for the robot to answer. A refusal is asked
/// again too, because a robot also refuses while HOME has not been held.
async fn keep_asking<A, F>(ask: A) -> Result<RobotPassword, AppError>
where
    A: Fn() -> F,
    F: Future<Output = Result<RobotPassword, AppError>>,
{
    let deadline = Instant::now() + PAIRING_TIMEOUT;
    let mut last_error = None;
    loop {
        let attempt = timeout(ATTEMPT_TIMEOUT, ask()).await.unwrap_or_else(|_| {
            Err(AppError::Pairing(
                "the robot did not answer; hold HOME until it plays a tune".to_owned(),
            ))
        });
        match &attempt {
            Ok(_) => tracing::info!("robot answered with its password"),
            Err(error) if last_error.as_ref() != Some(error) => {
                tracing::warn!(%error, "pairing attempt failed");
                last_error = Some(error.clone());
            }
            Err(_) => {}
        }
        if attempt.is_ok() || Instant::now() + ATTEMPT_PAUSE >= deadline {
            return attempt;
        }
        sleep(ATTEMPT_PAUSE).await;
    }
}

async fn ask_once(robot: SocketAddr) -> Result<RobotPassword, AppError> {
    let connector = roomba_tls_connector().map_err(|error| AppError::Pairing(error.to_string()))?;
    let tcp = TcpStream::connect(robot)
        .await
        .map_err(|error| AppError::Pairing(format!("tcp connect failed: {error}")))?;
    let ssl = Ssl::new(connector.context())
        .map_err(|error| AppError::Pairing(format!("tls session failed: {error}")))?;
    let mut stream = SslStream::new(ssl, tcp)
        .map_err(|error| AppError::Pairing(format!("tls stream failed: {error}")))?;
    Pin::new(&mut stream)
        .connect()
        .await
        .map_err(|error| AppError::Pairing(format!("tls handshake failed: {error}")))?;

    stream
        .write_all(&PASSWORD_REQUEST)
        .await
        .map_err(|error| AppError::Pairing(format!("password request failed: {error}")))?;

    let mut buffer = Vec::with_capacity(64);
    let mut chunk = [0_u8; 256];

    loop {
        let read = stream
            .read(&mut chunk)
            .await
            .map_err(|error| AppError::Pairing(format!("password response failed: {error}")))?;
        if read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..read]);

        if is_complete(&buffer) {
            break;
        }
    }

    let password = decode_password(&buffer)?;
    RobotPassword::parse(&password).map_err(|error| AppError::Pairing(error.to_string()))
}

/// The reply is `f0 <length>` and then that many bytes. They can arrive in pieces.
fn is_complete(buffer: &[u8]) -> bool {
    match buffer {
        [0xf0, length, rest @ ..] => rest.len() >= usize::from(*length),
        _ => buffer.len() >= TARGET_PASSWORD_PACKET,
    }
}

fn extract_password_bytes(buffer: &[u8]) -> Option<&[u8]> {
    if buffer.len() < MIN_PASSWORD_PACKET {
        return None;
    }

    if buffer[0] == 0xf0 && buffer.len() > 7 && buffer[2..7] == PASSWORD_MAGIC {
        return Some(&buffer[7..]);
    }

    if let Some(index) = find_subslice(buffer, &PASSWORD_MAGIC) {
        let start = index + PASSWORD_MAGIC.len();
        if buffer.len() > start {
            return Some(&buffer[start..]);
        }
    }

    None
}

fn decode_password(buffer: &[u8]) -> Result<String, AppError> {
    if buffer == REFUSED_REPLY {
        return Err(AppError::PasswordRefused);
    }
    let password_bytes = extract_password_bytes(buffer).ok_or_else(|| {
        AppError::Pairing(
            "robot did not return credentials; hold HOME until it plays a tune, then retry"
                .to_owned(),
        )
    })?;

    let password = String::from_utf8_lossy(password_bytes)
        .trim_matches(char::from(0))
        .trim()
        .to_owned();

    if password.is_empty() {
        return Err(AppError::Pairing(
            "robot returned an empty password; hold HOME until it plays a tune, then retry"
                .to_owned(),
        ));
    }

    if !password.starts_with(":1:") {
        return Err(AppError::Pairing(
            "robot returned an unexpected password format; hold HOME until it plays a tune, then retry"
                .to_owned(),
        ));
    }

    Ok(password)
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

#[cfg(test)]
#[path = "pairing_robot.rs"]
mod robot;

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::future::pending;

    use super::robot::{Answer, PASSWORD, robot};
    use super::*;

    #[test]
    fn extracts_password_after_seven_byte_header() {
        let mut packet = vec![0xf0, 0x23, 0xef, 0xcc, 0x3b, 0x29, 0x00];
        packet.extend_from_slice(b":1:1486937829:gktkDoYpWaDxCfGh\0\0");
        let password = decode_password(&packet).expect("password");
        assert_eq!(password, ":1:1486937829:gktkDoYpWaDxCfGh");
    }

    #[tokio::test(start_paused = true)]
    async fn a_robot_that_refuses_until_home_is_held_is_asked_again() {
        let asked = Cell::new(0);
        let password = keep_asking(|| {
            asked.set(asked.get() + 1);
            let answer = if asked.get() < 10 {
                Err(AppError::PasswordRefused)
            } else {
                Ok(RobotPassword::parse(":1:1486937829:gktkDoYpWaDxCfGh").expect("password"))
            };
            async { answer }
        })
        .await;
        assert!(password.is_ok());
        assert_eq!(asked.get(), 10);
    }

    #[tokio::test(start_paused = true)]
    async fn a_robot_that_never_gives_its_password_is_left_after_a_while() {
        let started = Instant::now();
        let refused = keep_asking(|| async { Err(AppError::PasswordRefused) }).await;
        assert!(matches!(refused, Err(AppError::PasswordRefused)));
        assert!(started.elapsed() <= PAIRING_TIMEOUT);
    }

    #[tokio::test(start_paused = true)]
    async fn a_robot_that_stays_silent_at_first_is_asked_again() {
        let asked = Cell::new(0);
        let password = keep_asking(|| {
            asked.set(asked.get() + 1);
            let is_silent = asked.get() < 3;
            async move {
                if is_silent {
                    pending::<()>().await;
                }
                Ok(RobotPassword::parse(PASSWORD).expect("password"))
            }
        })
        .await;
        assert!(password.is_ok());
        assert_eq!(asked.get(), 3);
    }

    #[tokio::test(start_paused = true)]
    async fn a_robot_that_is_always_silent_asks_for_home() {
        let silent = keep_asking(pending).await.expect_err("silent");
        assert!(silent.to_string().contains("hold HOME"));
    }

    #[tokio::test]
    async fn home_held_after_the_first_question_still_pairs() {
        let robot = robot([Answer::Refuses, Answer::Password]).await;
        let password = keep_asking(|| ask_once(robot)).await.expect("password");
        assert_eq!(password.expose(), PASSWORD);
    }

    #[tokio::test]
    async fn a_robot_that_hangs_up_or_restarts_still_pairs() {
        let robot = robot([Answer::HangsUp, Answer::SpeaksNoTls, Answer::Password]).await;
        let password = keep_asking(|| ask_once(robot)).await.expect("password");
        assert_eq!(password.expose(), PASSWORD);
    }

    #[tokio::test]
    async fn a_password_in_pieces_is_put_together() {
        let robot = robot([Answer::PasswordInPieces]).await;
        let password = ask_once(robot).await.expect("password");
        assert_eq!(password.expose(), PASSWORD);
    }

    #[tokio::test]
    async fn a_robot_that_refuses_says_so() {
        let robot = robot([Answer::Refuses]).await;
        assert!(matches!(
            ask_once(robot).await,
            Err(AppError::PasswordRefused)
        ));
    }

    #[tokio::test]
    async fn an_unusable_answer_is_an_error_that_does_not_repeat_it() {
        for answer in [
            Answer::HangsUp,
            Answer::NothingInside,
            Answer::Blank,
            Answer::CutShort,
            Answer::Damaged,
            Answer::SpeaksNoTls,
        ] {
            let robot = robot([answer]).await;
            let error = ask_once(robot).await.expect_err("unusable");
            assert!(matches!(error, AppError::Pairing(_)), "{answer:?}: {error}");
            assert!(!error.to_string().contains("gktkDo"), "{answer:?}");
        }
    }

    #[tokio::test]
    async fn a_robot_that_is_not_there_is_an_error() {
        let nobody = std::net::TcpListener::bind("127.0.0.1:0").expect("port");
        let address = nobody.local_addr().expect("address");
        drop(nobody);
        assert!(matches!(ask_once(address).await, Err(AppError::Pairing(_))));
    }

    #[test]
    fn a_refusal_is_told_apart_from_a_silent_robot() {
        assert!(is_complete(&REFUSED_REPLY));
        assert_eq!(
            decode_password(&REFUSED_REPLY),
            Err(AppError::PasswordRefused)
        );
        let refused = decode_password(&[0xf0, 0x05, 0xef, 0xcc, 0x3b, 0x29, 0x00]);
        assert!(matches!(refused, Err(AppError::Pairing(_))));
    }

    #[test]
    fn a_reply_in_pieces_is_read_to_its_end() {
        let mut packet = vec![0xf0, 0x23, 0xef, 0xcc, 0x3b, 0x29, 0x00];
        packet.extend_from_slice(b":1:1486937829:gktkDoYpWaDxCfGh");
        assert!(!is_complete(&packet[..2]));
        assert!(!is_complete(&packet[..20]));
        assert!(is_complete(&packet));
    }

    #[test]
    fn a_malformed_password_is_not_repeated_in_the_error() {
        let mut packet = vec![0xf0, 0x23, 0xef, 0xcc, 0x3b, 0x29, 0x00];
        packet.extend_from_slice(b"hunter2hunter2");
        let error = decode_password(&packet).expect_err("malformed");
        assert!(!error.to_string().contains("hunter2"));
    }

    #[test]
    fn rejects_truncated_dorita_style_slice() {
        let mut packet = vec![0xf0, 0x23, 0xef, 0xcc, 0x3b, 0x29, 0x00];
        packet.extend_from_slice(b":1:1486937829:gktkDoYpWaDxCfGh");
        let wrong = String::from_utf8_lossy(&packet[13..]).into_owned();
        assert_ne!(wrong, ":1:1486937829:gktkDoYpWaDxCfGh");
        assert!(!wrong.starts_with(":1:"));
    }
}
