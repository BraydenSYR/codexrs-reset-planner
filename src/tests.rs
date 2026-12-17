use gateway_plugin_sdk::{
    Manifest,
    call::{
        data::{QuotaDetails, QuotaWindowDetails},
        host::AuthRuntimeAccount,
        services::accounts::ResetCreditAutomationStatus,
    },
    client::{HttpBody, HttpResponse},
};
use serde_json::{Value, json};

use crate::{
    MANIFEST, accounts,
    management::{self, ApiError, MAX_BYTES, Route, parse},
    native::{self, Endpoint},
    quota,
};

#[test]
fn private_management_only() {
    let manifest = Manifest::from_author_slice(MANIFEST).unwrap();
    assert_eq!(manifest.plugin_id().unwrap(), "xiaoyu.reset-planner");
    assert_eq!(manifest.contributes.len(), 1);
    crate::plugin().unwrap();
    let registration = management::registration();
    assert!(registration.callbacks.is_empty());
    assert_eq!(registration.resources.len(), 1);
    assert!(!registration.resources[0].public);
    assert_eq!(registration.pages[0].entry, "assets/planner.html");
    assert_eq!(registration.routes.len(), 2);
    assert!(
        registration
            .routes
            .iter()
            .all(|route| route.method == "GET")
    );
}

#[test]
fn query_is_strict_and_has_no_user_selected_outbound_path() {
    assert_eq!(parse("GET", "accounts", "", false), Ok(Route::Accounts));
    for fresh in ["0", "1"] {
        assert_eq!(
            parse(
                "GET",
                "snapshot",
                &format!("fresh={fresh}&id=acct_t"),
                false
            ),
            Ok(Route::Snapshot("acct_t"))
        );
    }
    assert_eq!(
        parse("GET", "history", "id=acct_t", false).unwrap_err().0,
        404
    );
    for query in [
        "id=foo",
        "id=",
        "?id=acct_a",
        "id=acct_x&id=acct_y",
        "id=acct_x&fresh=2",
        "id=acct_x&fresh=0&fresh=1",
        "id=acct_x%26foo=1",
        "id=acct_../x",
        "id=acct_x#y",
        "id=acct_x&url=a",
        "id=acct_\n",
        "id=acct_x&days=28",
        "id=acct_x&",
    ] {
        assert!(parse("GET", "snapshot", query, false).is_err());
    }
    assert!(parse("POST", "accounts", "", false).is_err());
    assert!(parse("GET", "accounts", "", true).is_err());
    assert!(parse("GET", "accounts", "id=acct_x", false).is_err());
    assert!(parse("GET", "reset-credits", "", false).is_err());
}

fn account() -> AuthRuntimeAccount {
    serde_json::from_value(json!({
        "account_id": "acct_t", "provider_id": "openai", "credential_revision": 7,
        "name": "team", "email": "private@example.test", "upstream_user_id": "up-user",
        "upstream_account_id": "up-account", "plan_type": "plus", "authentication_kind": "oauth",
        "enabled": false, "credential_state": "active", "has_refresh_token": true,
    }))
    .unwrap()
}

#[test]
fn account_projection_preserves_disabled_and_hides_private_fields() {
    let mut account = account();
    assert_eq!(
        accounts::summary(&account).unwrap(),
        json!({"id":"acct_t", "name":"team", "plan":"plus", "enabled":false})
    );
    for private in [
        "private@example.test",
        "a@b (primary)",
        "up-account",
        "name / up-user",
        "sk-private-example",
        "eyJexample.payload.signature",
        "Bearer example",
    ] {
        account.name = private.into();
        assert!(
            !accounts::summary(&account)
                .unwrap()
                .to_string()
                .contains(private)
        );
    }
    account.authentication_kind = "api_key".into();
    assert!(accounts::summary(&account).is_none());
    account.authentication_kind = "oauth".into();
    account.provider_id = "other".into();
    assert!(accounts::summary(&account).is_none());
}

#[test]
fn refresh_is_accepted_only_with_a_stable_binding_at_inventory_read() {
    let before = account();
    let mut after = before.clone();
    after.credential_revision += 1;
    assert!(accounts::check_identity(&before, &after, true).is_ok());
    assert_eq!(
        accounts::check_identity(&before, &after, false),
        Err(ApiError::CHANGED)
    );
    after.upstream_account_id = Some("replacement".into());
    assert_eq!(
        accounts::check_identity(&before, &after, true),
        Err(ApiError::CHANGED)
    );
    after.credential_revision = before.credential_revision;
    assert_eq!(
        accounts::check_identity(&before, &after, false),
        Err(ApiError::CHANGED)
    );
}

#[tokio::test]
async fn native_requests_are_bounded_and_never_forward_headers_or_bodies() {
    for (endpoint, path) in [
        (Endpoint::Subscription, "personal-info"),
        (Endpoint::Inventory, "reset-credits"),
    ] {
        let mut request = endpoint.request("acct_t", 4321).unwrap();
        assert_eq!(request.method, "GET");
        assert_eq!(
            request.uri,
            format!("/api/admin/accounts/{path}?accountId=acct_t")
        );
        assert_eq!(request.timeout_ms, Some(4321));
        assert!(request.settings.is_null() && request.headers.is_empty());
        assert!(request.body.read().await.unwrap().is_none());
        assert!(endpoint.request("acct_t&admin=true", 123).is_none());
        assert!(endpoint.request("acct_t", 0).is_none());
    }
}

#[tokio::test]
async fn native_envelope_checks_http_business_status_schema_and_size() {
    for (status, body) in [
        (401, br#"{"code":200,"data":{}}"#.to_vec()),
        (429, b"private error".to_vec()),
        (200, br#"{"code":500,"data":{}}"#.to_vec()),
        (200, b"not-json".to_vec()),
        (200, vec![0; MAX_BYTES + 1]),
    ] {
        let mut response = HttpResponse::new(status, HttpBody::from_bytes(body));
        let error = native::read::<Value>(&mut response).await.unwrap_err();
        assert!(!error.contains("private"));
    }
    let mut response = HttpResponse::new(
        200,
        HttpBody::from_bytes(br#"{"code":200,"data":{}}"#.to_vec()),
    );
    assert!(
        native::read::<native::Inventory>(&mut response)
            .await
            .is_err()
    );
}

#[test]
fn subscription_normalizes_offsets_and_never_uses_display_or_profile_fields() {
    let info = serde_json::from_value(json!({
        "profile":{"name":"private"}, "profileError":"private",
        "subscription": {"startsAt":null,"expiresAt":"2026-01-01T08:00:00.912+08:00",
            "expiresAtDisplay":"ignored", "observedAt":"2025-12-31T23:59:58Z", "willRenew":false}
    }))
    .unwrap();
    assert_eq!(
        native::subscription_view(info).unwrap(),
        json!({"start":null,"end":1767225600,"observed":1767225598,"renew":false})
    );
    for data in [
        json!({"subscription":null}),
        json!({"subscription":{"expiresAt":"not a date"}}),
    ] {
        assert!(native::subscription_view(serde_json::from_value(data).unwrap()).is_none());
    }
}

#[test]
fn inventory_preserves_actual_count_and_unknown_values_but_not_credit_identifiers() {
    let input = serde_json::from_value(json!({"availableCount":3,"credits":[
        {"id":"private","title":"discard", "status":"available","expiresAt":"2026-01-01T00:00:00Z","resetType":"codex_rate_limits"},
        {"id":"private","status":"available"}, {"id":"second","expiresAt":"?"}
    ]})).unwrap();
    let mut issues = vec![];
    let view = native::inventory_view(input, 123, &mut issues).unwrap();
    assert_eq!(
        view,
        json!({"count":3,"observed":123,"cards":[
            {"expiry":1767225600,"type":"codex_rate_limits","status":"available"},
            {"expiry":null,"type":null,"status":null}
        ]})
    );
    assert_eq!(issues.len(), 2);
    issues.clear();
    let empty = serde_json::from_value(json!({"availableCount":0,"credits":[]})).unwrap();
    assert_eq!(
        native::inventory_view(empty, 123, &mut issues).unwrap()["count"],
        0
    );
    assert!(issues.is_empty());
}

#[test]
fn automation_keeps_zero_threshold_and_never_uses_discovery_as_next_consume() {
    let mut data = ResetCreditAutomationStatus {
        enabled: true,
        lead_minutes: 10,
        weekly_trigger_remaining_percent: Some(0),
        next_discovery_at: Some("2026-01-02T00:00:00Z".into()),
        next_consume_at: Some("2026-01-01T00:00:00Z".into()),
        last_result: Some("pending".into()),
    };
    assert_eq!(
        native::automation_view(data.clone()).unwrap(),
        json!({"enabled":true,"lead":10,"threshold":0,"next":null,"result":"pending"})
    );
    data.weekly_trigger_remaining_percent = None;
    assert_eq!(
        native::automation_view(data.clone()).unwrap()["next"],
        1767225600
    );
    data.next_consume_at = None;
    data.last_result = Some("private".into());
    let view = native::automation_view(data).unwrap();
    assert!(view["next"].is_null() && view["result"].is_null());
}

fn window(id: &str, period: u64, used: Option<f64>) -> QuotaWindowDetails {
    QuotaWindowDetails {
        key: format!("{id}:{period}s"),
        group: "shortTerm".into(),
        label: "ignored".into(),
        limit_id: Some(id.into()),
        limit_name: None,
        role: None,
        window_seconds: Some(period),
        used_percent: used,
        reset_at_ms: Some(120_123),
        limit_reached: false,
    }
}

fn details(windows: Vec<QuotaWindowDetails>) -> QuotaDetails {
    QuotaDetails {
        schema_version: 1,
        account_id: "acct_t".into(),
        observed_at_ms: Some(90_999),
        limit_reached: true,
        windows,
        credits: None,
    }
}

#[test]
fn windows_are_account_wide_and_classified_by_inclusive_duration_not_slot() {
    for (week, short) in [(574_560, 17_100), (635_040, 18_900)] {
        let data = details(vec![
            window("model", week, Some(100.0)),
            window(" CoDeX ", short, None),
            window("codex", week, Some(0.0)),
        ]);
        let mut issues = vec![];
        let quota = quota::snapshot(Some(&data), 100, &mut issues).unwrap();
        assert!(issues.is_empty());
        assert_eq!(quota["observed"], 90);
        assert!(quota["weekly"].get("used").is_none());
        assert_eq!(quota["weekly"]["stale"], false);
        assert_eq!(quota["short"]["reset"], 120);
        assert!(quota["short"]["used"].is_null());
    }
}

#[test]
fn ambiguous_expired_or_unobserved_data_never_becomes_a_fresh_time() {
    let mut data = details(vec![
        window("codex", 604_800, None),
        window("codex", 605_000, Some(30.0)),
        window("codex", 18_000, Some(101.0)),
    ]);
    let mut issues = vec![];
    let view = quota::snapshot(Some(&data), 120, &mut issues).unwrap();
    assert!(view["weekly"].is_null() && view["short"]["used"].is_null());
    assert_eq!(view["short"]["stale"], true);
    assert_eq!(issues.len(), 1);
    data.observed_at_ms = None;
    assert_eq!(
        quota::snapshot(Some(&data), 100, &mut issues).unwrap()["short"]["stale"],
        true
    );
    data.windows.clear();
    assert!(quota::snapshot(Some(&data), 100, &mut issues).is_none());
}

#[test]
fn reset_times_are_independent_of_balance_and_limit_flags() {
    let mut reference = None;
    for used in [None, Some(0.0), Some(37.5), Some(80.0), Some(100.0)] {
        let mut data = details(vec![
            window("codex", 604800, used),
            window("codex", 18000, used),
        ]);
        for w in &mut data.windows {
            w.limit_reached = used == Some(100.0);
        }
        let view = quota::snapshot(Some(&data), 100, &mut vec![]).unwrap();
        assert_eq!(
            view["weekly"],
            json!({"period":604800,"reset":120,"stale":false})
        );
        assert_eq!(reference.get_or_insert_with(|| view.clone()), &view);
    }
}

#[test]
fn responses_are_bounded_no_store_and_errors_are_safe_json() {
    let reply = management::reply(Err(ApiError::CHANGED)).unwrap();
    assert_eq!(reply.result.status, 409);
    assert!(
        reply
            .result
            .headers
            .iter()
            .any(|header| header.name == "cache-control" && header.value == b"no-store")
    );
    assert_eq!(
        serde_json::from_slice::<Value>(&reply.payload).unwrap(),
        json!({"error":ApiError::CHANGED.1})
    );
    let oversized = management::reply(Ok(json!({"ignored":"x".repeat(MAX_BYTES)}))).unwrap();
    assert_eq!(oversized.result.status, 502);
    assert!(oversized.payload.len() < MAX_BYTES);
}
