use std::time::Duration;

use gateway_plugin_sdk::{
    ErrorCode, PluginFault,
    call::{
        management::{
            ManagementPage, ManagementRegistration, ManagementRequest, ManagementResource,
            ManagementResponse, ManagementRoute,
        },
        middleware::MiddlewareHeader,
    },
    client::{HostClient, TypedCall, TypedReply},
};
use serde_json::{Value, json};
use time::OffsetDateTime;
use tokio::sync::Semaphore;

use crate::{accounts, native, quota};

const JSON: &str = "application/json";
const PAGE: &str = "assets/planner.html";
pub const MAX_BYTES: usize = 1024 * 1024;
static SNAPSHOTS: Semaphore = Semaphore::const_new(2);

pub fn registration() -> ManagementRegistration {
    ManagementRegistration {
        routes: ["accounts", "snapshot"]
            .into_iter()
            .map(|path| ManagementRoute {
                method: "GET".into(),
                path: path.into(),
                request_content_types: vec![],
                response_content_types: vec![JSON.into()],
            })
            .collect(),
        resources: vec![ManagementResource {
            path: PAGE.into(),
            public: false,
        }],
        pages: vec![ManagementPage {
            id: "planner".into(),
            title: "重置卡规划".into(),
            description: None,
            entry: PAGE.into(),
            icon: None,
        }],
        callbacks: vec![],
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApiError(pub u16, pub &'static str);

impl ApiError {
    const INVALID: Self = Self(400, "请求参数无效");
    pub const CHANGED: Self = Self(409, "账号身份发生变化，请重新读取账号列表");
    pub const BUSY: Self = Self(503, "宿主暂时无法完成读取，请稍后重试");
    pub const NOT_FOUND: Self = Self(404, "未找到支持的 OpenAI OAuth 账号");
}

pub fn now() -> i64 {
    OffsetDateTime::now_utc().unix_timestamp()
}

pub fn budget(host: &HostClient) -> Duration {
    let remaining = host.remaining_budget().unwrap_or(Duration::from_secs(45));
    remaining - (remaining / 5).min(Duration::from_secs(2))
}

#[derive(Debug, PartialEq, Eq)]
pub enum Route<'query> {
    Accounts,
    Snapshot(&'query str),
}

pub fn parse<'query>(
    method: &str,
    path: &str,
    query: &'query str,
    has_body: bool,
) -> Result<Route<'query>, ApiError> {
    if method != "GET" {
        return Err(ApiError(405, "仅支持 GET 请求"));
    }
    if has_body || query.len() > 256 {
        return Err(ApiError::INVALID);
    }
    match path {
        "accounts" if query.is_empty() => return Ok(Route::Accounts),
        "accounts" => return Err(ApiError::INVALID),
        "snapshot" => {}
        _ => return Err(ApiError(404, "未找到规划接口")),
    }
    let mut id = None;
    let mut fresh = None;
    for field in query.split('&') {
        let (name, value) = field.split_once('=').ok_or(ApiError::INVALID)?;
        match name {
            "id" if id.is_none() && accounts::valid_id(value) => id = Some(value),
            "fresh" if fresh.is_none() && matches!(value, "0" | "1") => {
                fresh = Some(value);
            }
            _ => return Err(ApiError::INVALID),
        }
    }
    let id = id.ok_or(ApiError::INVALID)?;
    Ok(Route::Snapshot(id))
}

pub async fn handle(
    call: TypedCall<ManagementRequest>,
) -> Result<TypedReply<ManagementResponse>, PluginFault> {
    let ManagementRequest {
        method,
        path,
        query,
        ..
    } = call.request;
    drop(call.request.headers);
    drop(call.context);
    let has_body = !call.payload.is_empty();
    drop(call.payload);
    let response = match parse(&method, &path, &query, has_body) {
        Ok(Route::Accounts) => accounts::list(&call.host).await,
        Ok(Route::Snapshot(id)) => snapshot(&call.host, id).await,
        Err(error) => Err(error),
    };
    reply(response)
}

pub fn reply(
    response: Result<Value, ApiError>,
) -> Result<TypedReply<ManagementResponse>, PluginFault> {
    let (mut status, data) = match response {
        Ok(data) => (200, data),
        Err(ApiError(status, message)) => (status, json!({"error": message})),
    };
    let mut payload = serde_json::to_vec(&data)
        .map_err(|_| PluginFault::new(ErrorCode::Fault, "无法生成规划响应"))?;
    if payload.len() > MAX_BYTES {
        status = 502;
        payload = r#"{"error":"宿主返回的数据过大"}"#.as_bytes().to_vec();
    }
    Ok(TypedReply::new(ManagementResponse {
        status,
        content_type: JSON.into(),
        headers: vec![
            MiddlewareHeader {
                name: "cache-control".into(),
                value: b"no-store".to_vec(),
            },
            MiddlewareHeader {
                name: "x-content-type-options".into(),
                value: b"nosniff".to_vec(),
            },
        ],
    })
    .with_payload(payload))
}

async fn snapshot(host: &HostClient, id: &str) -> Result<Value, ApiError> {
    let _permit = tokio::time::timeout(budget(host), SNAPSHOTS.acquire())
        .await
        .map_err(|_| ApiError::BUSY)?
        .map_err(|_| ApiError::BUSY)?;
    let before = accounts::member(host, id).await?;
    let mut issues = Vec::new();
    let inventory = native::inventory(host, id, &mut issues).await;
    let account = accounts::member(host, id).await?;
    accounts::check_identity(&before, &account, true)?;
    let automation = native::automation(host, id, &mut issues).await;
    let subscription = native::subscription(host, id, &mut issues).await;
    let details = quota::details(host, id).await;
    let after = accounts::member(host, id).await?;
    accounts::check_identity(&account, &after, false)?;
    let as_of = now();
    let quota = quota::snapshot(details.as_ref(), as_of, &mut issues);
    Ok(json!({
        "id": id, "asOf": as_of, "plan": accounts::label(after.plan_type.as_deref()),
        "subscription": subscription, "quota": quota, "inventory": inventory,
        "automation": automation, "issues": issues,
    }))
}
