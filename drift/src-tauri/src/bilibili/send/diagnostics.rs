use tauri::{AppHandle, Manager};

use crate::bilibili::session;

use super::state::{now_unix, SendDanmakuState};

pub(super) fn diagnostic_lines(app: &AppHandle) -> Vec<String> {
    let (is_logged_in, has_bili_jct) = match session::load_cookie_bundle() {
        Ok(Some(bundle)) => (
            !session::is_expired(bundle.expires_at, now_unix()),
            !bundle.bili_jct.trim().is_empty(),
        ),
        Ok(None) | Err(_) => (false, false),
    };
    let last_result = app
        .try_state::<SendDanmakuState>()
        .map(|state| state.last_result_snapshot())
        .unwrap_or_default();

    let mut lines = vec![
        format!("send.auth.is_logged_in={}", is_logged_in),
        format!("send.auth.has_bili_jct={}", has_bili_jct),
        format!(
            "send.last_code={}",
            last_result
                .code
                .map_or("".to_string(), |code| code.to_string())
        ),
    ];
    lines.extend(last_error_diagnostic_lines(last_result.error.as_deref()));
    lines
}

fn last_error_diagnostic_lines(error: Option<&str>) -> [String; 2] {
    let Some(error) = error else {
        return [
            "send.last_error=".to_string(),
            "send.last_error_length=0".to_string(),
        ];
    };

    [
        "send.last_error=<redacted>".to_string(),
        format!("send.last_error_length={}", error.chars().count()),
    ]
}

#[cfg(test)]
mod tests {
    use super::last_error_diagnostic_lines;

    #[test]
    fn redacts_last_error_and_keeps_length_only() {
        let lines = last_error_diagnostic_lines(Some("SESSDATA=secret 用户正文"));

        assert_eq!(lines[0], "send.last_error=<redacted>");
        assert_eq!(lines[1], "send.last_error_length=20");
        assert!(!lines.iter().any(|line| line.contains("secret")));
        assert!(!lines.iter().any(|line| line.contains("用户正文")));
    }

    #[test]
    fn reports_empty_last_error_without_redaction_marker() {
        assert_eq!(
            last_error_diagnostic_lines(None),
            [
                "send.last_error=".to_string(),
                "send.last_error_length=0".to_string()
            ]
        );
    }
}
