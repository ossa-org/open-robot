use std::time::Duration;

use bytes::BytesMut;
use mqttbytes::v4::{self, Connect, ConnectReturnCode, Login, Packet, Publish, Subscribe};
use mqttbytes::{Error as CodecError, QoS};
use open_roomba_app::AppError;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::time::timeout;

use super::transport::ByteStream;

const MAX_PACKET_BYTES: usize = 1024 * 1024;
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);

/// MQTT 3.1.1 packets over a byte stream.
pub struct MqttWire {
    stream: Box<dyn ByteStream>,
    buffer: BytesMut,
}

impl MqttWire {
    /// Logs in. The client id and the username are both the robot id.
    pub async fn login(
        stream: Box<dyn ByteStream>,
        robot_id: &str,
        password: &str,
        keep_alive_secs: u16,
    ) -> Result<Self, AppError> {
        let mut wire = Self {
            stream,
            buffer: BytesMut::new(),
        };
        let mut connect = Connect::new(robot_id);
        connect.keep_alive = keep_alive_secs;
        connect.clean_session = false;
        connect.login = Some(Login {
            username: robot_id.to_owned(),
            password: password.to_owned(),
        });
        wire.write(|buffer| connect.write(buffer)).await?;
        match wire.next().await? {
            Packet::ConnAck(ack) => match ack.code {
                ConnectReturnCode::Success => Ok(wire),
                ConnectReturnCode::BadUserNamePassword | ConnectReturnCode::NotAuthorized => {
                    Err(AppError::PasswordRejected)
                }
                code => Err(AppError::Gateway(format!("login refused: {code:?}"))),
            },
            other => Err(AppError::Gateway(format!(
                "unexpected packet during login: {other:?}"
            ))),
        }
    }

    /// Does not wait for an acknowledgement. The 600 series on firmware 3.5 never sends one.
    pub async fn subscribe(&mut self, topic: &str) -> Result<(), AppError> {
        let mut subscribe = Subscribe::new(topic, QoS::AtMostOnce);
        subscribe.pkid = 1;
        self.write(|buffer| subscribe.write(buffer)).await
    }

    pub async fn publish(&mut self, topic: &str, payload: String) -> Result<(), AppError> {
        let publish = Publish::new(topic, QoS::AtMostOnce, payload);
        self.write(|buffer| publish.write(buffer)).await
    }

    pub async fn ping(&mut self) -> Result<(), AppError> {
        self.write(|buffer| v4::PingReq.write(buffer)).await
    }

    /// Frees the robot's single local slot at once instead of after its keep-alive.
    pub async fn close(mut self) {
        let _ = self.write(|buffer| v4::Disconnect.write(buffer)).await;
        let _ = timeout(Duration::from_secs(1), self.stream.shutdown()).await;
    }

    /// The next packet. Safe to drop and call again: partial bytes stay buffered.
    pub async fn next(&mut self) -> Result<Packet, AppError> {
        loop {
            match v4::read(&mut self.buffer, MAX_PACKET_BYTES) {
                Ok(packet) => return Ok(packet),
                Err(CodecError::InsufficientBytes(_)) => {}
                Err(error) => {
                    return Err(AppError::Gateway(format!("unreadable packet: {error}")));
                }
            }
            let size = self
                .stream
                .read_buf(&mut self.buffer)
                .await
                .map_err(|error| AppError::Gateway(format!("read failed: {error}")))?;
            if size == 0 {
                return Err(AppError::Gateway(
                    "the robot closed the connection".to_owned(),
                ));
            }
        }
    }

    async fn write(
        &mut self,
        encode: impl FnOnce(&mut BytesMut) -> Result<usize, CodecError>,
    ) -> Result<(), AppError> {
        let mut buffer = BytesMut::new();
        encode(&mut buffer)
            .map_err(|error| AppError::Gateway(format!("packet encoding failed: {error}")))?;
        timeout(WRITE_TIMEOUT, async {
            self.stream.write_all(&buffer).await?;
            self.stream.flush().await
        })
        .await
        .map_err(|_| AppError::Gateway("write timed out".to_owned()))?
        .map_err(|error| AppError::Gateway(format!("write failed: {error}")))
    }
}
