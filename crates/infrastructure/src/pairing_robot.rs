//! A robot that is only there to be paired. It listens on this machine and speaks real TLS.

use std::net::SocketAddr;
use std::pin::Pin;
use std::time::Duration;

use openssl::asn1::Asn1Time;
use openssl::hash::MessageDigest;
use openssl::pkey::PKey;
use openssl::rsa::Rsa;
use openssl::ssl::{Ssl, SslAcceptor, SslMethod};
use openssl::x509::X509;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::sleep;
use tokio_openssl::SslStream;

pub const PASSWORD: &str = ":1:1486937829:gktkDoYpWaDxCfGh";
const QUESTION: [u8; 7] = [0xf0, 0x05, 0xef, 0xcc, 0x3b, 0x29, 0x00];

/// What the robot does when it is asked for its password.
#[derive(Debug, Clone, Copy)]
pub enum Answer {
    Password,
    PasswordInPieces,
    Refuses,
    NothingInside,
    Blank,
    CutShort,
    Damaged,
    HangsUp,
    SpeaksNoTls,
}

/// Starts a robot that gives one answer to each connection, in order.
pub async fn robot<const N: usize>(answers: [Answer; N]) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("port");
    let address = listener.local_addr().expect("address");
    let acceptor = acceptor();
    tokio::spawn(async move {
        for answer in answers {
            let (stream, _) = listener.accept().await.expect("connection");
            reply(stream, &acceptor, answer).await;
        }
    });
    address
}

async fn reply(mut tcp: TcpStream, acceptor: &SslAcceptor, answer: Answer) {
    if matches!(answer, Answer::SpeaksNoTls) {
        tcp.write_all(b"starting up").await.expect("write");
        return;
    }
    let ssl = Ssl::new(acceptor.context()).expect("session");
    let mut stream = SslStream::new(ssl, tcp).expect("stream");
    Pin::new(&mut stream).accept().await.expect("handshake");
    let mut question = [0; QUESTION.len()];
    stream.read_exact(&mut question).await.expect("question");
    assert_eq!(question, QUESTION);

    match answer {
        Answer::Password => send(&mut stream, &packet(PASSWORD)).await,
        Answer::PasswordInPieces => {
            for piece in packet(PASSWORD).chunks(9) {
                send(&mut stream, piece).await;
                sleep(Duration::from_millis(5)).await;
            }
        }
        Answer::Refuses => {
            let mut refusal = QUESTION;
            refusal[6] = 0x03;
            send(&mut stream, &refusal).await;
        }
        Answer::NothingInside => send(&mut stream, &QUESTION).await,
        Answer::Blank => send(&mut stream, &packet("\0\0\0\0")).await,
        Answer::CutShort => send(&mut stream, &packet(PASSWORD)[..4]).await,
        Answer::Damaged => send(&mut stream, &packet("gktkDoYpWaDxCfGh")).await,
        Answer::HangsUp | Answer::SpeaksNoTls => {}
    }
    Pin::new(&mut stream).shutdown().await.ok();
}

async fn send(stream: &mut SslStream<TcpStream>, bytes: &[u8]) {
    stream.write_all(bytes).await.expect("write");
    stream.flush().await.expect("flush");
}

fn packet(password: &str) -> Vec<u8> {
    let mut packet = QUESTION.to_vec();
    packet.extend_from_slice(password.as_bytes());
    packet[1] = u8::try_from(packet.len() - 2).expect("length");
    packet
}

fn acceptor() -> SslAcceptor {
    let key = PKey::from_rsa(Rsa::generate(2048).expect("key")).expect("key");
    let mut certificate = X509::builder().expect("certificate");
    certificate.set_pubkey(&key).expect("key");
    certificate
        .set_not_before(&Asn1Time::days_from_now(0).expect("time"))
        .expect("start");
    certificate
        .set_not_after(&Asn1Time::days_from_now(1).expect("time"))
        .expect("end");
    certificate
        .sign(&key, MessageDigest::sha256())
        .expect("signature");
    let mut acceptor = SslAcceptor::mozilla_intermediate(SslMethod::tls()).expect("acceptor");
    acceptor.set_private_key(&key).expect("key");
    acceptor
        .set_certificate(&certificate.build())
        .expect("certificate");
    acceptor.build()
}
