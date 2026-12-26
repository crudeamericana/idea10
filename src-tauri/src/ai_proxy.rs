use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;

#[derive(Debug, Clone, Deserialize)]
pub struct AiHttpRequest {
    pub url: String,
    pub method: String,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiHttpResponse {
    pub ok: bool,
    pub status: u16,
    pub body: String,
}

/// Validates that the target endpoint uses http or https scheme only.
pub fn validate_endpoint_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url.trim())
        .map_err(|e| format!("Invalid AI endpoint URL '{url}': {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!(
            "Unsupported URL scheme '{other}'. Only http and https are allowed."
        )),
    }
}

pub async fn execute_ai_http_request(req: AiHttpRequest) -> Result<AiHttpResponse, String> {
    let url = validate_endpoint_url(&req.url)?;
    let timeout_ms = req.timeout_ms.unwrap_or_else(|| {
        if req.method.eq_ignore_ascii_case("GET") {
            10_000
        } else {
            120_000
        }
    });

    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let method = req.method.to_ascii_uppercase();
    let mut builder = match method.as_str() {
        "GET" => client.get(url),
        "POST" => client.post(url),
        other => return Err(format!("Unsupported HTTP method '{other}'")),
    };

    if let Some(headers) = req.headers {
        for (k, v) in headers {
            builder = builder.header(&k, &v);
        }
    }

    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let response = builder.send().await.map_err(|e| {
        if e.is_timeout() {
            format!(
                "Request timed out after {}s while contacting '{}'.",
                timeout_ms / 1000,
                req.url
            )
        } else if e.is_connect() {
            format!(
                "Could not connect to '{}'. Ensure your AI server (e.g. Ollama) is running or check your endpoint URL.",
                req.url
            )
        } else {
            format!("HTTP request failed: {e}")
        }
    })?;

    let status = response.status().as_u16();
    let ok = response.status().is_success();
    let body = response
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;

    Ok(AiHttpResponse { ok, status, body })
}

pub async fn execute_ai_http_stream<F>(req: AiHttpRequest, mut on_chunk: F) -> Result<u16, String>
where
    F: FnMut(String) -> Result<(), String>,
{
    let url = validate_endpoint_url(&req.url)?;
    let timeout_ms = req.timeout_ms.unwrap_or(180_000);

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let method = req.method.to_ascii_uppercase();
    let mut builder = match method.as_str() {
        "GET" => client.get(url),
        "POST" => client.post(url),
        other => return Err(format!("Unsupported HTTP method '{other}'")),
    };

    if let Some(headers) = req.headers {
        for (k, v) in headers {
            builder = builder.header(&k, &v);
        }
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let mut response = builder.send().await.map_err(|e| {
        if e.is_timeout() {
            format!(
                "Stream timed out after {}s while contacting '{}'.",
                timeout_ms / 1000,
                req.url
            )
        } else if e.is_connect() {
            format!(
                "Could not connect to '{}'. Ensure your AI server (e.g. Ollama) is running.",
                req.url
            )
        } else {
            format!("HTTP stream failed: {e}")
        }
    })?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        let err_body = response.text().await.unwrap_or_default();
        return Err(format!(
            "Streaming request failed (HTTP {status}): {}",
            err_body.chars().take(300).collect::<String>()
        ));
    }

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Failed while reading stream chunk: {e}"))?
    {
        let text = String::from_utf8_lossy(&chunk).into_owned();
        if !text.is_empty() {
            on_chunk(text)?;
        }
    }

    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_http_and_https_urls() {
        assert!(validate_endpoint_url("http://localhost:11434/api/tags").is_ok());
        assert!(validate_endpoint_url("https://api.anthropic.com/v1/messages").is_ok());
    }

    #[test]
    fn rejects_non_http_schemes_and_invalid_urls() {
        assert!(validate_endpoint_url("file:///etc/passwd").is_err());
        assert!(validate_endpoint_url("ftp://localhost/model").is_err());
        assert!(validate_endpoint_url("javascript:alert(1)").is_err());
        assert!(validate_endpoint_url("not-a-url").is_err());
    }

    #[test]
    fn stream_rejects_file_scheme() {
        let res = tauri::async_runtime::block_on(execute_ai_http_stream(
            AiHttpRequest {
                url: "file:///etc/passwd".to_string(),
                method: "GET".to_string(),
                headers: None,
                body: None,
                timeout_ms: Some(1000),
            },
            |_| Ok(()),
        ));
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Unsupported URL scheme"));
    }

    #[test]
    fn returns_clean_error_on_unreachable_port() {
        let res = tauri::async_runtime::block_on(execute_ai_http_request(AiHttpRequest {
            url: "http://127.0.0.1:1/api/tags".to_string(),
            method: "GET".to_string(),
            headers: None,
            body: None,
            timeout_ms: Some(2000),
        }));
        assert!(res.is_err());
        let msg = res.unwrap_err();
        assert!(
            msg.contains("Could not connect")
                || msg.contains("timed out")
                || msg.contains("HTTP request failed")
        );
    }
}
