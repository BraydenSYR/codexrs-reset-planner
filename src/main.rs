#![forbid(unsafe_code)]

mod accounts;
mod management;
mod native;
mod quota;

#[cfg(test)]
mod tests;

use gateway_plugin_sdk::{
    Manifest, Stage,
    client::{
        AuthorError, ComposedPlugin, PluginBuilder, PluginSession, SessionConfig, SessionError,
    },
};

const MANIFEST: &[u8] = include_bytes!("../plugin.json");

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut session = PluginSession::accept(
        tokio::io::stdin(),
        tokio::io::stdout(),
        SessionConfig::default(),
    )
    .await?;
    session.set_call_budgets([(Stage::Management, 45_000)].into())?;
    let manifest = Manifest::from_author_slice(MANIFEST)?;
    let handshake = session.handshake();
    if handshake.plugin_id != manifest.plugin_id()? || handshake.contributes != manifest.contributes
    {
        return Err(SessionError::Handshake.into());
    }
    session.run(plugin()?).await?;
    Ok(())
}

fn plugin() -> Result<ComposedPlugin, AuthorError> {
    PluginBuilder::from_json(MANIFEST)?
        .management(management::registration(), management::handle)?
        .build()
}
