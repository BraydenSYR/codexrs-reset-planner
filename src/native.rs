use std::{collections::HashSet, time::Duration};

use gateway_plugin_sdk::{
    call::{
        middleware::http::Version,
        services::accounts::{GetResetCreditAutomation, ResetCreditAutomationStatus},
    },
    client::{HostClient, HttpBody, HttpFrame, HttpRequest, HttpResponse},
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};
use tokio::time::timeout;

use crate::{
    accounts::{label, valid_id},
    management::{MAX_BYTES, budget, now},
};

#[derive(Clone, Copy)]
pub enum Endpoint {
    Inventory,
    Subscription,
}

impl Endpoint {
    pub fn request(self, id: &str, timeout_ms: u64) -> Option<HttpRequest> {
        if !valid_id(id) || timeout_ms == 0 {
            return None;
        }
        let path = match self {
            Self::Inventory => "reset-credits",
            Self::Subscription => "personal-info",
        };
        Some(HttpRequest {
            settings: Value::Null,
            method: "GET".into(),
            uri: format!("/api/admin/accounts/{path}?accountId={id}"),
            version: Version::Http11,
            headers: vec![],
            timeout_ms: Some(timeout_ms),
            body: HttpBody::empty(),
        })
    }
}

#[derive(Deserialize)]
struct Envelope<Data> {
    code: u32,
    data: Data,
}

pub async fn read<Data: DeserializeOwned>(
    response: &mut HttpResponse,
) -> Result<Data, &'static str> {
    if response.status != 200 {
        return Err(match response.status {
            401 | 403 => "鉴权失败",
            404 => "账号或功能不可用",
            409 => "账号数据冲突",
            429 => "请求过于频繁（429），请稍后重试",
            408 | 504 => "查询超时",
            _ => "宿主查询失败",
        });
    }
    let mut bytes = Vec::new();
    for _ in 0..1024 {
        match response.body.read().await.map_err(|_| "响应读取失败")? {
            Some(HttpFrame::Data(frame)) if frame.len() <= MAX_BYTES - bytes.len() => {
                bytes.extend(frame)
            }
            Some(HttpFrame::Data(_)) => return Err("响应过大"),
            Some(HttpFrame::Trailers(_)) => continue,
            None => {
                let envelope: Envelope<Data> =
                    serde_json::from_slice(&bytes).map_err(|_| "响应格式无效")?;
                return (envelope.code == 200)
                    .then_some(envelope.data)
                    .ok_or("宿主查询未成功");
            }
        }
    }
    Err("响应分帧过多")
}

async fn get<Data: DeserializeOwned>(
    host: &HostClient,
    id: &str,
    endpoint: Endpoint,
) -> Result<Data, &'static str> {
    let limit = budget(host).min(Duration::from_secs(16));
    let request = endpoint
        .request(id, limit.as_millis() as u64)
        .ok_or("查询超时")?;
    let mut response = timeout(limit, host.dispatch_http(request))
        .await
        .map_err(|_| "查询超时")?
        .map_err(|_| "宿主接口不可用")?;
    let result = timeout(
        budget(host).min(Duration::from_secs(3)),
        read(&mut response),
    )
    .await
    .unwrap_or(Err("响应读取超时"));
    if result.is_err() {
        let _ = timeout(Duration::from_millis(500), response.body.close()).await;
    }
    result
}

fn rfc3339(value: Option<&str>) -> Option<i64> {
    let timestamp = OffsetDateTime::parse(value?, &Rfc3339)
        .ok()?
        .unix_timestamp();
    (timestamp > 0).then_some(timestamp)
}

#[derive(Deserialize)]
pub struct PersonalInfo {
    subscription: Option<Subscription>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Subscription {
    starts_at: Option<String>,
    expires_at: String,
    will_renew: Option<bool>,
    observed_at: Option<String>,
}

pub fn subscription_view(info: PersonalInfo) -> Option<Value> {
    let subscription = info.subscription?;
    let end = rfc3339(Some(&subscription.expires_at))?;
    let start = rfc3339(subscription.starts_at.as_deref()).filter(|start| *start < end);
    Some(json!({
        "start": start, "end": end, "renew": subscription.will_renew,
        "observed": rfc3339(subscription.observed_at.as_deref()),
    }))
}

pub async fn subscription(host: &HostClient, id: &str, issues: &mut Vec<String>) -> Option<Value> {
    match get(host, id, Endpoint::Subscription).await {
        Ok(info) => {
            let result = subscription_view(info);
            if result.is_none() {
                issues.push("宿主未提供有效的订阅周期".into());
            }
            result
        }
        Err(reason) => {
            issues.push(format!("订阅：{reason}"));
            None
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    available_count: u64,
    credits: Vec<Card>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Card {
    id: String,
    expires_at: Option<String>,
    reset_type: Option<String>,
    status: Option<String>,
}

pub fn inventory_view(
    inventory: Inventory,
    observed: i64,
    issues: &mut Vec<String>,
) -> Option<Value> {
    if inventory.available_count > 9_007_199_254_740_991 {
        issues.push("宿主库存总数无效".into());
        return None;
    }
    let mut cards = Vec::new();
    let mut ids = HashSet::new();
    let mut available = 0;
    let mut incomplete = false;
    for card in inventory.credits {
        if cards.len() == 2048 {
            issues.push("库存明细过多，已截断".into());
            break;
        }
        if card.id.trim().is_empty() || !ids.insert(card.id) {
            incomplete = true;
            continue;
        }
        let expiry = rfc3339(card.expires_at.as_deref());
        let kind = label(card.reset_type.as_deref());
        let status = label(card.status.as_deref());
        if status.is_some_and(|value| value.eq_ignore_ascii_case("available")) {
            available += 1;
            incomplete |= expiry.is_none_or(|end| end <= observed) || kind.is_none();
        }
        incomplete |= status.is_none();
        cards.push(json!({"expiry": expiry, "type": kind, "status": status}));
    }
    if available != inventory.available_count {
        issues.push("库存总数与可用卡明细不一致".into());
    }
    if incomplete {
        issues.push("部分卡片的状态、类型或截止时间无法确认".into());
    }
    Some(json!({"count": inventory.available_count, "cards": cards, "observed": observed}))
}

pub async fn inventory(host: &HostClient, id: &str, issues: &mut Vec<String>) -> Option<Value> {
    match get(host, id, Endpoint::Inventory).await {
        Ok(inventory) => inventory_view(inventory, now(), issues),
        Err(reason) => {
            issues.push(format!("库存：{reason}"));
            None
        }
    }
}

pub fn automation_view(status: ResetCreditAutomationStatus) -> Option<Value> {
    let threshold = status.weekly_trigger_remaining_percent;
    if threshold.is_some_and(|percent| percent > 100) {
        return None;
    }
    let next = if status.enabled && threshold.is_none() {
        rfc3339(status.next_consume_at.as_deref())
    } else {
        None
    };
    let result = status.last_result.as_deref().filter(|value| {
        matches!(
            *value,
            "pending"
                | "expired_unknown"
                | "discovery_failed"
                | "weekly_quota_above_threshold"
                | "awaiting_weekly_recovery"
                | "weekly_quota_unavailable"
                | "nothing_to_reset"
                | "not_redeemed"
                | "reset"
                | "already_redeemed"
        )
    });
    Some(json!({
        "enabled": status.enabled, "lead": status.lead_minutes, "threshold": threshold,
        "next": next, "result": result,
    }))
}

pub async fn automation(host: &HostClient, id: &str, issues: &mut Vec<String>) -> Option<Value> {
    let result = timeout(
        budget(host).min(Duration::from_secs(4)),
        host.service::<GetResetCreditAutomation>(id.to_owned()),
    )
    .await
    .ok()
    .and_then(Result::ok)
    .and_then(automation_view);
    if result.is_none() {
        issues.push("无法读取原生自动化状态".into());
    }
    result
}
