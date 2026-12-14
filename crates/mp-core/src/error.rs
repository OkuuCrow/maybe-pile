//! User-safe structured errors, mirroring `src/shared/result.ts`. Messages are safe to show;
//! they never carry stack traces, secrets or paths the user did not choose.

use serde::Serialize;

/// Stable error codes (same strings as `ERROR_CODES` in TypeScript).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    Validation,
    NotFound,
    Conflict,
    Database,
    Io,
    Permission,
    DiskFull,
    FileLocked,
    Cancelled,
    UnsupportedVersion,
    Corrupt,
    TooLarge,
    ProviderRateLimited,
    ProviderUnauthorized,
    ProviderNotFound,
    ProviderNetwork,
    ProviderTimeout,
    ProviderMalformed,
    ProviderUnavailable,
    ProviderNotConfigured,
    Forbidden,
    ReadOnly,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSafeError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recovery: Option<String>,
}

impl UserSafeError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        UserSafeError { code, message: message.into(), recovery: None }
    }
    pub fn with_recovery(mut self, recovery: impl Into<String>) -> Self {
        self.recovery = Some(recovery.into());
        self
    }
}

impl std::fmt::Display for UserSafeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for UserSafeError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_like_typescript() {
        let e = UserSafeError::new(ErrorCode::UnsupportedVersion, "Newer.").with_recovery("Update.");
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"code":"UNSUPPORTED_VERSION","message":"Newer.","recovery":"Update."}"#
        );
    }
}
