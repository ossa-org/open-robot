use open_roomba_app::AppError;
use openssl::ssl::{SslConnector, SslMethod, SslOptions, SslVerifyMode};

/// Accepts what robots offer: self-signed certificates, legacy renegotiation, and, on older
/// firmware, a single cipher. Tightening any of it locks real robots out.
pub fn roomba_tls_connector() -> Result<SslConnector, AppError> {
    let mut builder = SslConnector::builder(SslMethod::tls()).map_err(map_openssl_error)?;
    builder.set_verify(SslVerifyMode::NONE);
    builder.set_options(SslOptions::ALLOW_UNSAFE_LEGACY_RENEGOTIATION);
    builder
        .set_cipher_list("AES128-SHA256:DEFAULT:!DH")
        .map_err(map_openssl_error)?;
    Ok(builder.build())
}

fn map_openssl_error(error: openssl::error::ErrorStack) -> AppError {
    AppError::Gateway(format!("tls configuration failed: {error}"))
}
