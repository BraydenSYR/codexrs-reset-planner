use std::collections::HashSet;

use gateway_plugin_sdk::{
    ErrorCode,
    call::host::{
        AUTH_GET_RUNTIME, AUTH_LIST, AuthGetRequest, AuthListRequest, AuthListResult,
        AuthRuntimeAccount,
    },
    client::HostClient,
};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};

use crate::management::{ApiError, MAX_BYTES, budget};

pub fn valid_id(id: &str) -> bool {
    id.starts_with("acct_")
        && (6..=128).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
}

fn sensitive(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    value.contains(['@', '＠'])
        || value.contains("eyJ")
        || lower.contains("bearer ")
        || lower
            .split_ascii_whitespace()
            .any(|part| part.starts_with("sk-"))
}

pub fn label(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|text| {
        (1..=64).contains(&text.len())
            && !sensitive(text)
            && text.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.' | b' ')
            })
    })
}

fn supported(account: &AuthRuntimeAccount) -> bool {
    account.provider_id == "openai"
        && account.authentication_kind == "oauth"
        && valid_id(&account.account_id)
}

pub fn summary(account: &AuthRuntimeAccount) -> Option<Value> {
    if !supported(account) {
        return None;
    }
    let id = &account.account_id;
    let name = account.name.trim();
    let private = name.is_empty()
        || name.len() > 200
        || sensitive(name)
        || name.chars().any(char::is_control)
        || [
            account.upstream_account_id.as_deref(),
            account.upstream_user_id.as_deref(),
        ]
        .into_iter()
        .flatten()
        .any(|value| !value.is_empty() && name.contains(value));
    let name = if private {
        format!("OpenAI · …{}", &id[5.max(id.len().saturating_sub(6))..])
    } else {
        name.to_owned()
    };
    Some(json!({
        "id": id, "name": name, "plan": label(account.plan_type.as_deref()), "enabled": account.enabled,
    }))
}

async fn projection<Output: DeserializeOwned>(
    host: &HostClient,
    method: &'static str,
    input: impl Serialize,
) -> Result<Output, ApiError> {
    let payload = serde_json::to_vec(&input).map_err(|_| ApiError::BUSY)?;
    let reply = tokio::time::timeout(budget(host), host.call(method, json!({}), payload))
        .await
        .map_err(|_| ApiError::BUSY)?
        .map_err(|error| match error.into_plugin_fault().code {
            ErrorCode::Rejected => ApiError::NOT_FOUND,
            ErrorCode::Conflict => ApiError::CHANGED,
            _ => ApiError::BUSY,
        })?;
    if reply.result != json!({}) {
        return Err(ApiError::BUSY);
    }
    serde_json::from_slice(&reply.payload).map_err(|_| ApiError::BUSY)
}

pub async fn list(host: &HostClient) -> Result<Value, ApiError> {
    let mut accounts = Vec::new();
    let mut ids = HashSet::new();
    let mut cursors = HashSet::new();
    let mut cursor = None;
    let mut bytes_left = MAX_BYTES - 128;
    let mut partial = false;
    'pages: for index in 0..64 {
        let input = AuthListRequest {
            provider_id: Some("openai".into()),
            cursor,
            limit: 200,
        };
        let page: AuthListResult = match projection(host, AUTH_LIST, input).await {
            Ok(page) => page,
            Err(error) if index == 0 => return Err(error),
            Err(_) => {
                partial = true;
                break;
            }
        };
        for item in page.accounts {
            let Some(row) = summary(&item) else {
                continue;
            };
            if !ids.insert(item.account_id) {
                partial = true;
                continue;
            }
            let size = row.to_string().len() + 1;
            if size > bytes_left {
                partial = true;
                break 'pages;
            }
            bytes_left -= size;
            accounts.push(row);
        }
        let Some(next) = page.next_cursor else {
            break;
        };
        if index == 63 || !valid_id(&next) || !cursors.insert(next.clone()) {
            partial = true;
            break;
        }
        cursor = Some(next);
    }
    Ok(json!({"accounts": accounts, "partial": partial}))
}

pub async fn member(host: &HostClient, id: &str) -> Result<AuthRuntimeAccount, ApiError> {
    let account: AuthRuntimeAccount = projection(
        host,
        AUTH_GET_RUNTIME,
        AuthGetRequest {
            account_id: id.into(),
        },
    )
    .await?;
    if !supported(&account) || account.account_id != id {
        return Err(ApiError::NOT_FOUND);
    }
    Ok(account)
}

pub fn check_identity(
    before: &AuthRuntimeAccount,
    after: &AuthRuntimeAccount,
    allow_refresh: bool,
) -> Result<(), ApiError> {
    let stable_binding = before
        .upstream_account_id
        .as_deref()
        .is_some_and(|id| !id.trim().is_empty())
        && before
            .upstream_user_id
            .as_deref()
            .is_some_and(|id| !id.trim().is_empty());
    if before.account_id != after.account_id
        || before.upstream_account_id != after.upstream_account_id
        || before.upstream_user_id != after.upstream_user_id
        || (before.credential_revision != after.credential_revision
            && !(allow_refresh
                && stable_binding
                && after.credential_revision > before.credential_revision))
    {
        return Err(ApiError::CHANGED);
    }
    Ok(())
}
