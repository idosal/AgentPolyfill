//! The helper's own sign-in (OAuth) for a server that needs it: off unless the
//! person lists the server under "Own sign-in (OAuth)" in `/config` and runs
//! `signin <server>`.
//!
//! The helper's connection to a server is a second one (Claude Code gives a
//! plugin neither a tool's UI metadata nor its own connection), so Claude
//! Code's sign-in is not on it, and the helper never reads Claude Code's
//! stored credentials (docs/polyfill-contract.md, 6). What it can do, for a
//! server the person chose, is sign in itself, with the MCP authorization
//! spec's flow as rmcp implements it (protected resource metadata, dynamic
//! client registration, authorization code with PKCE, refresh). That is a
//! separate grant, with its own life, so each step is the person's:
//!
//! - `mcp-apps-cli-helper signin <server>` shows a short consent page in the
//!   person's browser (served on a loopback address of its own, with a token
//!   against forged requests, stopped after the answer or a delay): what it
//!   means, where to keep the login (the macOS Keychain, or a file encrypted
//!   with a passphrase; a plain file is an advanced option), Accept or
//!   Refuse. Accept goes on to the server's own sign-in in the same tab and
//!   keeps the tokens. Without a browser (`--no-browser`), a y/N question in
//!   the terminal asks the same; `--yes` and `MCP_APPS_CLI_SIGNIN_YES=1` skip
//!   it (vault.rs for the stores, consent.rs for the page);
//! - `mcp-apps-cli-helper signout <server>` asks the server to revoke the
//!   tokens where it offers that (RFC 7009) and deletes them; a login it
//!   can't read, or that the server didn't revoke, is left in place so the
//!   person can try again, unless they pass `--local` (delete, ask nothing);
//!   `--url <address>` deletes the login of a server that is no longer
//!   configured. A helper that is running reads the login again for each
//!   request, so it stops with the deletion, and the two hold the same lock
//!   (vault.rs) so a token being refreshed is never written back after it;
//! - the mod tells the helper, with each request that names a server, whether
//!   the person listed it; only then does the helper's connection carry the
//!   token (refreshed by rmcp when it ends). Nothing is written to Claude
//!   Code's files.
//!
//! The helper uses it only for a server it may already use (config.rs), and
//! only over `https` or to a loopback address.

use std::collections::HashMap;
use std::io::{BufRead, IsTerminal, Write};
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use async_trait::async_trait;
use rmcp::transport::auth::{AuthClient, AuthError, AuthorizationManager, AuthorizationRequest, AuthorizationSession, CredentialRefreshGuard, CredentialStore, StoredCredentials};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use crate::vault::{self, Kind, PASSPHRASE_ENV, Place};

/// How long `signin` waits for the person to answer, in the browser, at each step.
const WAIT: Duration = Duration::from_secs(300);

/// Where the detail is.
pub const MORE: &str = "https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/claude-code#limits";

/// The tokens of one server.
struct TokenStore {
    place: Place,
    name: String,
    url: String,
}

impl TokenStore {
    fn of(place: Place, name: &str, url: &str) -> Self {
        TokenStore { place, name: name.to_string(), url: url.to_string() }
    }
}

/// The lock on the login of `name` at `url` (vault.rs), taken off the runtime's threads: it can wait.
async fn locked(name: &str, url: &str) -> Result<std::fs::File> {
    let (name, url) = (name.to_string(), url.to_string());
    tokio::task::spawn_blocking(move || vault::lock(&name, &url)).await?
}

fn failed(error: impl std::fmt::Display) -> AuthError {
    AuthError::CredentialStoreError(error.to_string())
}

#[async_trait]
impl CredentialStore for TokenStore {
    async fn load(&self) -> Result<Option<StoredCredentials>, AuthError> {
        match self.place.read().map_err(failed)? {
            Some(value) => serde_json::from_value(value).map(Some).map_err(failed),
            None => Ok(None),
        }
    }

    async fn save(&self, credentials: StoredCredentials) -> Result<(), AuthError> {
        self.place.write(&serde_json::to_value(&credentials).map_err(failed)?).map_err(failed)
    }

    async fn clear(&self) -> Result<(), AuthError> {
        self.place.delete().map_err(failed)
    }

    /// Held from before the kept tokens are read until the refreshed ones are
    /// written: each Claude Code session has a helper of its own with the same
    /// login, and a refresh token that rotates works once. The second helper
    /// waits, then reads what the first one wrote. `signout` holds it too.
    async fn acquire_refresh_guard(&self) -> Result<Option<CredentialRefreshGuard>, AuthError> {
        locked(&self.name, &self.url).await.map(|lock| Some(CredentialRefreshGuard::new(lock))).map_err(failed)
    }
}

/// A url the helper may sign in to or send a token to: `https`, or an address
/// on this machine itself (a token never travels in the clear over a network).
pub fn allowed(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            || (u.scheme() == "http"
                && match u.host() {
                    Some(url::Host::Domain(host)) => host.eq_ignore_ascii_case("localhost") || host.to_ascii_lowercase().ends_with(".localhost"),
                    Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
                    Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
                    None => false,
                })
    })
}

/// The client for `name` at `url`, carrying its token and refreshing it, if
/// the person signed in to it with `signin` (the caller has checked that they
/// listed the server), and the store the login is kept in.
pub async fn client(name: &str, url: &str) -> Result<Option<(AuthClient<reqwest::Client>, Kind)>> {
    if !allowed(url) {
        return Ok(None);
    }
    let Some(place) = vault::kept(name, url)? else { return Ok(None) };
    let mut manager = AuthorizationManager::new(url).await.map_err(|e| anyhow!("{e}"))?;
    let kind = place.kind();
    manager.set_credential_store(TokenStore::of(place, name, url));
    if !manager.initialize_from_store().await.map_err(|e| anyhow!("{e}"))? {
        return Ok(None);
    }
    // No redirect is followed: the token goes to the server's own url only.
    let http = reqwest::Client::builder().pool_max_idle_per_host(0).redirect(reqwest::redirect::Policy::none()).build()?;
    Ok(Some((AuthClient::new(http, manager), kind)))
}

/// Starts the flow with the server: its metadata, a client registered, and
/// the address the person opens. The tokens go to `place` when it is done.
async fn begin(name: &str, url: &str, place: Place, redirect: &str) -> Result<AuthorizationSession> {
    let mut manager = AuthorizationManager::new(url).await.map_err(|e| anyhow!("{e}"))?;
    manager.set_credential_store(TokenStore::of(place, name, url));
    let found = manager.resolve_metadata().await.map_err(|e| anyhow!("the server's sign-in page was not found: {e}"))?;
    manager.set_metadata(found.metadata);
    let request = AuthorizationRequest::new(redirect.to_string()).with_client_name("mcp-apps-cli");
    AuthorizationSession::new(manager, request).await.map_err(|(_, e)| anyhow!("{e}"))
}

/// Makes the folder a file store needs.
fn prepare(place: &Place) -> Result<()> {
    if let Place::File(path) | Place::Encrypted(path, _) = place {
        crate::store::private_folder(path.parent().context("no folder to keep the sign-in in")?)?;
    }
    Ok(())
}

fn check_url(name: &str, url: &str) -> Result<()> {
    if !allowed(url) {
        bail!("\"{name}\" is at {url}: the helper signs in only to an https address, or one on this machine");
    }
    Ok(())
}

/// Signs in to `name` at `url`, the tokens going to `place`: `show` is given
/// the address the person opens (the terminal path prints it and tries the
/// browser). Returns when the tokens are kept.
pub async fn signin(name: &str, url: &str, place: Place, show: impl FnOnce(&str)) -> Result<()> {
    check_url(name, url)?;
    prepare(&place)?;
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let mut requests = listen(listener, port);
    let session = begin(name, url, place, &format!("http://127.0.0.1:{port}/callback")).await?;
    show(&session.auth_url);
    callback(&mut requests, port, session).await
}

/// The `state` this sign-in sent the person to the server with: its return carries it back.
fn sent_state(auth_url: &str) -> Option<String> {
    url::Url::parse(auth_url).ok()?.query_pairs().find(|(key, _)| key == "state").map(|(_, value)| value.into_owned())
}

/// A server's word, safe to show: no control characters, not long.
fn shown(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(200).collect()
}

/// The browser's return from the server's sign-in page (`/callback?code=…&state=…`).
/// Only a return that carries this sign-in's `state` is one: any other request
/// to the address is refused and the wait goes on, so nothing else on this
/// machine can end the sign-in or stand in for the server's answer. The tab is
/// told how it went once that is known: after the code was exchanged and the
/// tokens kept, or with what went wrong.
async fn callback(requests: &mut Requests, port: u16, session: AuthorizationSession) -> Result<()> {
    let state = sent_state(&session.auth_url).context("the server's sign-in address carries no state")?;
    let returned = async {
        loop {
            let (mut stream, request) = requests.next().await?;
            if request.method != "GET" || request.path() != "/callback" {
                respond(&mut stream, "404 Not Found", "", "").await;
                continue;
            }
            if request.query("state").as_deref() != Some(state.as_str()) {
                respond(&mut stream, "400 Bad Request", "", "").await;
                continue;
            }
            let outcome = match request.query("error") {
                Some(error) => {
                    let detail = request.query("error_description").map(|d| format!(" ({})", shown(&d))).unwrap_or_default();
                    Err(anyhow!("the server refused the sign-in: {}{detail}", shown(&error)))
                }
                None => session.handle_callback_url(&format!("http://127.0.0.1:{port}{}", request.target)).await.map(|_| ()).map_err(|e| anyhow!("{e}")),
            };
            let page = match &outcome {
                Ok(()) => crate::consent::done_page(),
                Err(why) => crate::consent::failed_page(&format!("{why:#}")),
            };
            respond(&mut stream, "200 OK", "", &page).await;
            return outcome;
        }
    };
    tokio::time::timeout(WAIT, returned).await.map_err(|_| anyhow!("nobody answered in the browser"))?
}

// ---- a small HTTP server, for the consent page and the sign-in's return ----

struct Http {
    method: String,
    target: String,
    headers: HashMap<String, String>,
    body: String,
}

impl Http {
    fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or("")
    }
    fn query(&self, key: &str) -> Option<String> {
        let query = self.target.split_once('?')?.1;
        url::form_urlencoded::parse(query.as_bytes()).find(|(k, _)| k == key).map(|(_, v)| v.into_owned())
    }
    fn form(&self) -> HashMap<String, String> {
        url::form_urlencoded::parse(self.body.as_bytes()).map(|(k, v)| (k.into_owned(), v.into_owned())).collect()
    }
}

/// The most a request's head, and its body, may each weigh.
const MAX_PART: usize = 64 * 1024;

/// One request, read whole (headers and a body up to 64 KB each), or none.
async fn read_http<S: tokio::io::AsyncRead + Unpin>(stream: &mut S) -> Option<Http> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let n = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut chunk)).await.ok()?.ok()?;
        if n == 0 || buf.len() > 2 * MAX_PART {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
        let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") else { continue };
        let head = String::from_utf8_lossy(&buf[..end]).to_string();
        let mut lines = head.lines();
        let mut first = lines.next()?.split_whitespace();
        let (method, target) = (first.next()?.to_string(), first.next()?.to_string());
        let headers: HashMap<String, String> = lines.filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string())).collect();
        // A length that isn't a number, or is more than a form here ever is, ends it:
        // nothing is added to it or sliced by it before that.
        let length = match headers.get("content-length") {
            Some(declared) => declared.parse::<usize>().ok().filter(|length| *length <= MAX_PART)?,
            None => 0,
        };
        if end > MAX_PART {
            return None;
        }
        let whole = end.checked_add(4)?.checked_add(length)?;
        if buf.len() >= whole {
            let body = String::from_utf8_lossy(&buf[end + 4..whole]).to_string();
            return Some(Http { method, target, headers, body });
        }
    }
}

async fn respond(stream: &mut TcpStream, status: &str, extra: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\ncache-control: no-store\r\n\
         content-security-policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'\r\nx-frame-options: DENY\r\nreferrer-policy: same-origin\r\n{extra}\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(body.as_bytes()).await;
}

/// The requests this server gets from this machine, to its own address (a
/// page on another site can't reach it by a name that points here). Each
/// connection is read on its own, so a browser's idle spare connection (they
/// open some ahead) never holds up the one that carries the request.
struct Requests {
    rx: tokio::sync::mpsc::UnboundedReceiver<(TcpStream, Http)>,
}

fn listen(listener: TcpListener, port: u16) -> Requests {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((mut stream, peer)) = listener.accept().await {
            if !peer.ip().is_loopback() {
                continue;
            }
            let tx = tx.clone();
            tokio::spawn(async move {
                let Some(request) = read_http(&mut stream).await else { return };
                let host = request.headers.get("host").map(String::as_str).unwrap_or("");
                if host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}") {
                    respond(&mut stream, "400 Bad Request", "", "").await;
                    return;
                }
                let _ = tx.send((stream, request));
            });
        }
    });
    Requests { rx }
}

impl Requests {
    async fn next(&mut self) -> Result<(TcpStream, Http)> {
        self.rx.recv().await.context("the local server stopped")
    }
}

enum Answer {
    Refused,
    Accepted(Box<AuthorizationSession>, Place),
}

/// The consent page: served until the person accepts or refuses.
async fn wait_for_consent(requests: &mut Requests, port: u16, token: &str, name: &str, url: &str, about: &crate::about::About, place: &Place) -> Result<Answer> {
    let mut problem: Option<String> = None;
    loop {
        let (mut stream, request) = requests.next().await?;
        let origin_ok = request.headers.get("origin").is_none_or(|o| o == &format!("http://127.0.0.1:{port}") || o == &format!("http://localhost:{port}"));
        match (request.method.as_str(), request.path()) {
            ("GET", "/consent") if request.query("t").as_deref() == Some(token) => {
                respond(&mut stream, "200 OK", "", &crate::consent::page(name, url, about, place.kind(), token, problem.as_deref())).await;
            }
            ("POST", "/decision") if origin_ok && request.form().get("t").map(String::as_str) == Some(token) => {
                let form = request.form();
                if form.get("decision").map(String::as_str) != Some("accept") {
                    respond(&mut stream, "200 OK", "", &crate::consent::refused_page(name)).await;
                    return Ok(Answer::Refused);
                }
                match begin_prepared(name, url, place, port).await {
                    Ok(session) => {
                        let location = format!("location: {}\r\n", session.auth_url);
                        respond(&mut stream, "303 See Other", &location, "").await;
                        return Ok(Answer::Accepted(Box::new(session), place.clone()));
                    }
                    Err(why) => {
                        problem = Some(format!("{why:#}"));
                        respond(&mut stream, "200 OK", "", &crate::consent::page(name, url, about, place.kind(), token, problem.as_deref())).await;
                    }
                }
            }
            _ => respond(&mut stream, "404 Not Found", "", "").await,
        }
    }
}

/// The folder made, and the flow begun with the server.
async fn begin_prepared(name: &str, url: &str, place: &Place, port: u16) -> Result<AuthorizationSession> {
    prepare(place)?;
    begin(name, url, place.clone(), &format!("http://127.0.0.1:{port}/callback")).await
}

/// The browser path: consent page, then the server's own sign-in in the same
/// tab. `kind` is where the login is kept (the global setting, vault.rs);
/// `ready` is given the page's address. None: the person refused.
pub async fn signin_in_browser(name: &str, url: &str, kind: Kind, ready: impl FnOnce(&str)) -> Result<Option<Place>> {
    check_url(name, url)?;
    vault::usable(kind)?;
    // A page can't take a passphrase: an encrypted file's comes from the environment.
    let passphrase = vault::passphrase();
    if kind == Kind::Encrypted {
        match &passphrase {
            Some(p) => vault::check_passphrase(p)?,
            None => bail!("the logins are set to be kept in a file encrypted with a passphrase: set {PASSPHRASE_ENV} in the environment, or use another store (MCP_APPS_CLI_TOKEN_STORE)"),
        }
    }
    let place = Place::of(kind, name, url, passphrase).context("no folder to keep the sign-in in")?;
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let token = crate::tmp::random_hex(16)?;
    let mut requests = listen(listener, port);
    // What the server publishes about itself, for the page (what is missing is left out).
    let about = tokio::time::timeout(crate::about::BUDGET, crate::about::fetch(url)).await.unwrap_or_default();
    ready(&format!("http://127.0.0.1:{port}/consent?t={token}"));
    let answer = tokio::time::timeout(WAIT, wait_for_consent(&mut requests, port, &token, name, url, &about, &place)).await.map_err(|_| anyhow!("nobody answered in the browser"))??;
    match answer {
        Answer::Refused => Ok(None),
        Answer::Accepted(session, place) => {
            callback(&mut requests, port, *session).await?;
            Ok(Some(place))
        }
    }
}

/// The server `signin` or `signout` is about.
fn server_name(words: &[String]) -> Result<&String> {
    words.get(2).filter(|w| !w.starts_with("--")).with_context(|| format!("usage: mcp-apps-cli-helper {} <server>", words[1]))
}

/// Refuses, before anything is asked of the person or sent to the server, a
/// server whose sign-in the helper's connection would never use (mcp.rs,
/// `can_sign_in`): one that is not reached over streamable HTTP, one with an
/// `Authorization` header of the person's own, one that is not at an `https`
/// address or on this machine.
fn check_entry(name: &str, url: &str, config: &serde_json::Value) -> Result<()> {
    if crate::config::kind(config) != "http" {
        bail!("\"{name}\" is not a streamable HTTP server: the helper's own sign-in is only used over that transport");
    }
    if crate::mcp::has_own_authorization(config) {
        bail!("\"{name}\" has an Authorization header in its configuration, which is what gets sent: a sign-in here would never be used");
    }
    check_url(name, url)
}

/// The server `signin` or `signout` is about, its url and its configuration.
fn target(args: &crate::Args, words: &[String]) -> Result<(String, String, serde_json::Value)> {
    let name = server_name(words)?;
    let cwd = args.cwd.clone().unwrap_or_else(|| std::env::current_dir().unwrap_or_default());
    let entry = crate::config::resolve(args, &cwd, name).map_err(|why| anyhow!("not using MCP server \"{name}\": {why}"))?;
    let url = entry.config["url"].as_str().context("only a server reached by a url needs sign-in")?.to_string();
    Ok((name.clone(), url, entry.config))
}

fn flag(words: &[String], name: &str) -> bool {
    words.iter().any(|w| w == name)
}

/// The word after `name`, if both are there.
fn value(words: &[String], name: &str) -> Option<String> {
    words.iter().position(|w| w == name).and_then(|i| words.get(i + 1)).cloned()
}

/// The final lines of a sign-in that worked.
fn signed_in(name: &str, place: &Place) {
    println!("\nSigned in to {name}. The login is kept in the {}.", place.short());
    if matches!(place, Place::Encrypted(..)) {
        println!("When you start Claude Code, set {PASSPHRASE_ENV} in the environment: the helper can't ask for it.");
    }
    // From a terminal the helper can't read /config, so it can't know.
    println!("If \"{name}\" isn't under \"Own sign-in (OAuth)\" in /config, add it.");
}

/// `mcp-apps-cli-helper signin <server> [--yes] [--no-browser] [--token-store keychain|encrypted|file]`
pub async fn cli(args: crate::Args, words: &[String]) -> Result<()> {
    let (name, url, config) = target(&args, words)?;
    let name = name.as_str();
    check_entry(name, &url, &config)?;
    let kind = vault::chosen(words)?;
    // `--no-browser`, or MCP_APPS_CLI_NO_BROWSER in the environment: no browser is opened, for the consent or for the server's page.
    let no_browser = flag(words, "--no-browser") || std::env::var_os("MCP_APPS_CLI_NO_BROWSER").is_some();
    // `--yes`, or `MCP_APPS_CLI_SIGNIN_YES=1` for someone who always wants it
    // (a terminal can't read /config), and `--no-browser`: no consent page.
    let assumed = flag(words, "--yes") || std::env::var("MCP_APPS_CLI_SIGNIN_YES").is_ok_and(|v| !v.is_empty() && v != "0");
    // The login this sign-in will replace, if the same store holds one: read
    // now, revoked once the new one is kept (`retire_earlier`).
    let replaced = Place::of(kind, name, &url, vault::passphrase()).and_then(|place| place.read().ok().flatten());
    if !assumed && !flag(words, "--no-browser") {
        let interactive = std::io::stdin().is_terminal();
        let place = signin_in_browser(name, &url, kind, |page| {
            if interactive {
                println!("Press Enter to review and approve in your browser\n(or open: {page})");
                let page = page.to_string();
                // Not a task: a read of the terminal that never ends must not hold the process.
                std::thread::spawn(move || {
                    let mut line = String::new();
                    if std::io::stdin().lock().read_line(&mut line).is_ok() && !no_browser {
                        open_browser(&page);
                    }
                });
            } else {
                println!("Review and approve in your browser: {page}");
                if !no_browser {
                    open_browser(page);
                }
            }
        })
        .await?;
        match place {
            Some(place) => {
                signed_in(name, &place);
                retire_earlier(name, &url, &place, replaced).await;
            }
            None => println!("Not signed in to {name}."),
        }
        return Ok(());
    }
    // The terminal: the same question; the store is the global setting.
    vault::usable(kind)?;
    let mut passphrase = vault::passphrase();
    if kind == Kind::Encrypted {
        // One from the environment is held to the same rule as one typed here.
        match &passphrase {
            Some(given) => vault::check_passphrase(given)?,
            None => {
                if !std::io::stdin().is_terminal() {
                    bail!("a passphrase can't be asked for here: set {PASSPHRASE_ENV}");
                }
                let first = vault::prompt_passphrase("Passphrase (at least 8 characters): ")?;
                vault::check_passphrase(&first)?;
                if vault::prompt_passphrase("Again: ")? != first {
                    bail!("the two passphrases differ");
                }
                passphrase = Some(first);
            }
        }
    }
    let place = Place::of(kind, name, &url, passphrase).context("no folder to keep the sign-in in")?;
    if !assumed && !std::io::stdin().is_terminal() {
        bail!("signin asks a question: run it in a terminal, or pass --yes (or set MCP_APPS_CLI_SIGNIN_YES=1)");
    }
    // What the server says about itself, shown like the page does (what is missing is left out).
    let about = tokio::time::timeout(crate::about::BUDGET, crate::about::fetch(&url)).await.unwrap_or_default();
    let color = crate::ask::color_on();
    println!("{}", crate::ask::screen(name, &url, &about, kind, color));
    if assumed {
        println!("{}", crate::ask::disconnect_hint(name));
    } else {
        loop {
            print!("{}", crate::ask::question(name, &about));
            std::io::stdout().flush()?;
            let mut answer = String::new();
            let read = std::io::stdin().lock().read_line(&mut answer)?;
            match answer.trim().to_ascii_lowercase().as_str() {
                "y" | "yes" => break,
                "?" if read > 0 => println!("\n{}", crate::ask::details(name, &url, &about, color)),
                _ => {
                    println!("Not signed in to {name}.");
                    return Ok(());
                }
            }
        }
    }
    println!();
    signin(name, &url, place.clone(), |address| {
        println!("Open this address to sign in to {name}:\n{address}");
        if !no_browser {
            open_browser(address);
        }
    })
    .await?;
    signed_in(name, &place);
    retire_earlier(name, &url, &place, replaced).await;
    Ok(())
}

/// What came of asking a server to revoke a login.
enum Revocation {
    Asked,
    /// The server publishes no revocation endpoint.
    NotOffered,
    /// The login couldn't be read, so there was nothing to send.
    Unreadable(anyhow::Error),
    /// The server was asked and didn't do it, or couldn't be reached.
    Failed(anyhow::Error),
}

const ELSEWHERE: &str = "remove \"mcp-apps-cli\" in its connected apps";

/// Asks the server at `url` to revoke the tokens of the login `kept` (RFC
/// 7009), the refresh token first. False: it offers no way to.
async fn revoke_tokens(url: &str, kept: &serde_json::Value) -> Result<bool> {
    let manager = AuthorizationManager::new(url).await.map_err(|e| anyhow!("{e}"))?;
    let found = manager.resolve_metadata().await.map_err(|e| anyhow!("{e}"))?;
    let Some(endpoint) = found.metadata.additional_fields.get("revocation_endpoint").and_then(|v| v.as_str()).map(str::to_string) else { return Ok(false) };
    if !allowed(&endpoint) {
        bail!("its revocation address is {endpoint}, not https");
    }
    let http = reqwest::Client::builder().timeout(Duration::from_secs(10)).redirect(reqwest::redirect::Policy::none()).build()?;
    let client_id = kept["client_id"].as_str().unwrap_or_default();
    for (hint, field) in [("refresh_token", "refresh_token"), ("access_token", "access_token")] {
        let Some(token) = kept["token_response"][field].as_str() else { continue };
        let body = url::form_urlencoded::Serializer::new(String::new()).append_pair("token", token).append_pair("token_type_hint", hint).append_pair("client_id", client_id).finish();
        let sent = http.post(&endpoint).header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded").body(body).send().await?;
        if !sent.status().is_success() {
            bail!("it answered {}", sent.status());
        }
    }
    Ok(true)
}

/// Asks the server to revoke the login kept in `place`.
async fn revoke(url: &str, place: &Place) -> Revocation {
    let kept = match place.read() {
        Ok(Some(kept)) => kept,
        Ok(None) => return Revocation::Unreadable(anyhow!("what is kept there is not a login")),
        Err(why) => return Revocation::Unreadable(why),
    };
    match revoke_tokens(url, &kept).await {
        Ok(true) => Revocation::Asked,
        Ok(false) => Revocation::NotOffered,
        Err(why) => Revocation::Failed(why),
    }
}

fn deleted(place: &Place) {
    match place {
        Place::File(path) | Place::Encrypted(path, _) => println!("Deleted {}", path.display()),
        Place::Keychain(_) => println!("Removed the tokens from the macOS Keychain."),
    }
}

/// `mcp-apps-cli-helper signout <server> [--local] [--url <address>] [--mcp-config …] [--cwd …]`
///
/// The server is asked to revoke the tokens, then they are deleted. A login
/// that can't be read (an encrypted file without its passphrase), or that the
/// server didn't revoke, is left where it is: deleting it would leave a grant
/// alive with nothing left to end it with. `--local` deletes without asking
/// the server. `--url` is for a login whose server is no longer in the
/// configuration, or no longer allowed, or now at another address: it names
/// the address the login was made for, and nothing is sent to it.
pub async fn signout(args: crate::Args, words: &[String]) -> Result<()> {
    let name = server_name(words)?.clone();
    let named = value(words, "--url");
    let local = flag(words, "--local") || named.is_some();
    let url = match named {
        Some(url) => url,
        None => {
            let hint = format!("to delete a login kept for a server that is no longer configured or allowed, name its address: mcp-apps-cli-helper signout {name} --url <address> (nothing is sent to it)");
            target(&args, words).map_err(|why| anyhow!("{why:#}; {hint}"))?.1
        }
    };
    // Wherever it is kept: a login made before the store setting changed counts too.
    let places = vault::all_kept(&name, &url)?;
    if places.is_empty() {
        println!("Not signed in to {name}: nothing to delete.");
        return Ok(());
    }
    // No helper refreshes this login while it is revoked and deleted, or writes it back after.
    let _lock = locked(&name, &url).await?;
    let mut left = 0;
    for place in places {
        let again = format!("or delete it without asking {name}: mcp-apps-cli-helper signout {name} --local");
        if local {
            println!("{name} was not asked to revoke the tokens: {ELSEWHERE}.");
        } else {
            match revoke(&url, &place).await {
                Revocation::Asked => println!("Asked {name} to revoke the tokens."),
                Revocation::NotOffered => println!("{name} offers no way to revoke from here: {ELSEWHERE}."),
                Revocation::Unreadable(why) => {
                    println!("The login in the {} was left in place: it can't be read, so {name} was not asked to revoke it ({why:#}). Run signout again once it can, {again}", place.short());
                    left += 1;
                    continue;
                }
                Revocation::Failed(why) => {
                    println!("The login in the {} was left in place: {name} did not revoke the tokens ({why:#}). Run signout again later, {again}", place.short());
                    left += 1;
                    continue;
                }
            }
        }
        place.delete().map_err(|why| anyhow!("deleting the tokens from {}: {why}", place.describe()))?;
        deleted(&place);
    }
    if left > 0 {
        bail!("still signed in to {name}: {left} login{} left in place", if left == 1 { "" } else { "s" });
    }
    Ok(())
}

/// After a sign-in into `kept`, so that one login is active: the login it
/// replaced in the same store (`replaced`, read before it was written over)
/// is revoked, and the same server's login kept in another store (made before
/// the store setting changed) is revoked and removed. One that can't be
/// opened (an encrypted file without its passphrase) or that the server
/// didn't revoke is left alone, and said: `signout` finds it.
async fn retire_earlier(name: &str, url: &str, kept: &Place, replaced: Option<serde_json::Value>) {
    if let Some(replaced) = replaced.filter(|old| old["token_response"].is_object()) {
        match revoke_tokens(url, &replaced).await {
            Ok(true) => println!("Asked {name} to revoke the login this one replaces."),
            Ok(false) => println!("{name} offers no way to revoke the login this one replaces: {ELSEWHERE} (the older entry)."),
            Err(why) => println!("{name} did not revoke the login this one replaces ({why:#}): {ELSEWHERE} (the older entry)."),
        }
    }
    let others = match vault::all_kept(name, url) {
        Ok(places) => places,
        Err(why) => {
            println!("Whether an earlier login is kept elsewhere could not be checked: {why:#}");
            return;
        }
    };
    for place in others.into_iter().filter(|p| p.kind() != kept.kind()) {
        let said = match revoke(url, &place).await {
            Revocation::Asked => format!("Asked {name} to revoke the tokens."),
            Revocation::NotOffered => format!("{name} offers no way to revoke from here: {ELSEWHERE}."),
            Revocation::Unreadable(why) | Revocation::Failed(why) => {
                println!("An earlier login in the {} was left in place: {why:#}. To end it: mcp-apps-cli-helper signout {name}", place.short());
                continue;
            }
        };
        match place.delete() {
            Ok(()) => println!("Removed the earlier login kept in the {}. {said}", place.short()),
            Err(why) => println!("The earlier login in the {} could not be removed: {why:#}", place.short()),
        }
    }
}

fn open_browser(address: &str) {
    let (program, args): (&str, Vec<&str>) = if cfg!(target_os = "macos") {
        ("open", vec![address])
    } else if cfg!(windows) {
        ("rundll32", vec!["url.dll,FileProtocolHandler", address])
    } else {
        ("xdg-open", vec![address])
    };
    let _ = std::process::Command::new(program).args(args).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn();
}

#[cfg(test)]
mod tests {
    use super::{allowed, read_http};

    // The local server reads what any program on this machine can send it: a length that is
    // huge, or not a number, ends the request instead of being added to or sliced by.
    #[tokio::test]
    async fn a_request_that_declares_an_absurd_length_is_dropped() {
        let read = async |text: String| read_http(&mut text.as_bytes()).await;
        for length in [usize::MAX.to_string(), (usize::MAX - 3).to_string(), "65537".to_string(), "-1".to_string(), "many".to_string(), "99999999999999999999999999".to_string()] {
            assert!(read(format!("POST /decision HTTP/1.1\r\nHost: 127.0.0.1:1\r\nContent-Length: {length}\r\n\r\nt=x")).await.is_none(), "{length}");
        }
        let whole = read("POST /decision HTTP/1.1\r\nHost: 127.0.0.1:1\r\nContent-Length: 3\r\n\r\nt=xyz".to_string()).await.expect("a small form is read");
        assert_eq!((whole.method.as_str(), whole.path(), whole.body.as_str()), ("POST", "/decision", "t=x"));
        assert_eq!(read("GET /callback?code=c&state=s HTTP/1.1\r\nHost: 127.0.0.1:1\r\n\r\n".to_string()).await.unwrap().query("state").as_deref(), Some("s"));
    }

    // A token goes only over https or to this machine itself, never in the
    // clear over a network.
    #[test]
    fn only_https_and_loopback_addresses_are_allowed() {
        for url in ["https://mcp.example.com/mcp", "http://localhost:3212/mcp", "http://127.0.0.1:8/mcp", "http://[::1]:9/mcp", "http://app.localhost/mcp"] {
            assert!(allowed(url), "{url}");
        }
        for url in ["http://10.1.2.3/mcp", "http://192.168.1.5/mcp", "http://box.local:1/mcp", "http://mcp.example.com/mcp", "http://127.0.0.1.example.com/mcp", "ftp://localhost/mcp", "not a url"] {
            assert!(!allowed(url), "{url}");
        }
    }
}
