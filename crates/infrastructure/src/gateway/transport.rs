use std::io::ErrorKind;
use std::net::Ipv4Addr;
use std::pin::Pin;

use async_trait::async_trait;
use open_roomba_app::AppError;
use openssl::ssl::Ssl;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio_openssl::SslStream;

use crate::tls::roomba_tls_connector;

const MQTT_PORT: u16 = 8883;

pub trait ByteStream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> ByteStream for T {}

/// Opens a byte stream to a robot.
#[async_trait]
pub trait Dialer: Send + Sync {
    async fn dial(&self, address: Ipv4Addr) -> Result<Box<dyn ByteStream>, AppError>;
}

#[derive(Debug, Clone, Copy)]
pub struct TlsDialer;

#[async_trait]
impl Dialer for TlsDialer {
    async fn dial(&self, address: Ipv4Addr) -> Result<Box<dyn ByteStream>, AppError> {
        let connector = roomba_tls_connector()?;
        let tcp = TcpStream::connect((address, MQTT_PORT))
            .await
            .map_err(|error| {
                let cause = format!("tcp connect failed: {error}");
                if error.kind() == ErrorKind::ConnectionRefused {
                    AppError::Refusing(cause)
                } else {
                    AppError::Unreachable(cause)
                }
            })?;
        let ssl = Ssl::new(connector.context())
            .map_err(|error| AppError::Gateway(format!("tls session failed: {error}")))?;
        let mut stream = SslStream::new(ssl, tcp)
            .map_err(|error| AppError::Gateway(format!("tls stream failed: {error}")))?;
        Pin::new(&mut stream)
            .connect()
            .await
            .map_err(|error| AppError::Gateway(format!("tls handshake failed: {error}")))?;
        Ok(Box::new(stream))
    }
}
