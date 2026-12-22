# What the Files extension asks of a client that transfers files

Every rule the File Uploads and Downloads extension (`io.modelcontextprotocol/files`)
puts on a client or host that sends files and accepts downloads, with an id of our own for each. Source,
read on 3 December 2026:
[`specification/draft/file-uploads.md`](https://github.com/modelcontextprotocol/experimental-ext-file-uploads/blob/8a859b8f268926fe4beb84d78565e7cc6f9fa617/specification/draft/file-uploads.md)
in `modelcontextprotocol/experimental-ext-file-uploads` at commit `8a859b8`.

The extension is **Experimental**: anything in it can change without notice. Its own text
says the download shape hasn't been reviewed by the working group.

## Using the extension

| Id | Level | Rule | Where |
|---|---|---|---|
| K0 | MUST (derived) | Use the extension only on protocol revision 2026-07-28 or later, the revisions it is written for. | Header, Protocol Revisions |
| K1 | MUST | Declare the extension in the `io.modelcontextprotocol/clientCapabilities` metadata of every request that may need it, `tools/list` included. A server adds a download only to the result of a call that declared `download`. | Capabilities; Downloads |
| K2 | MUST NOT | Don't use the extension with a server that didn't advertise it. | Capabilities |
| K3 | SHOULD NOT | Don't enable it with a peer whose `revision` you don't know. Absent means the initial revision. | Capabilities |
| K4 | MUST | Ignore settings you don't recognise. | Capabilities |
| K5 | MUST NOT | Don't put any target in the model's context. | File Arguments (Hosts) |
| K6 | SHOULD NOT | Don't show a schema marked `x-mcp-file` to a model that writes its arguments as text. In an `anyOf` or `oneOf`, this covers the marked branch only. | File Arguments (Hosts) |
| K7 | MUST NOT | Don't put a file's bytes in the model's context to fill a file argument. | File Arguments (Hosts) |

## Fetching and keeping a file

| Id | Level | Rule | Where |
|---|---|---|---|
| D1 | MUST (derived) | Send a `GET` to the target's `url`, or its resolved `path`, with its `headers`. | Downloads |
| D2 | MUST (derived) | Only `200` is success, or `206` in answer to a range request. | Downloads |
| D3 | MAY | Use range requests to split or resume a download. | Downloads |
| D4 | MUST | Check `size`, and `digest` if present, on the whole file after any `Content-Encoding` is removed. Discard a file that fails. | Downloads |
| D5 | MUST | Abort once the decoded bytes exceed `size`. | Downloads |
| D6 | MUST | Treat `name`, `mimeType`, `size` and the bytes as untrusted. | Downloads |
| D7 | MUST NOT | Don't use `name` as a path without reducing it to a safe base name. | Downloads |
| D8 | MUST | Save only in a directory you control, which nothing runs or loads configuration from, unless the user chooses the location. | Downloads |
| D9 | MUST NOT | Don't overwrite an existing file without the user's approval. | Downloads |
| D10 | MUST NOT | Don't set execute permission. | Downloads |
| D11 | SHOULD NOT | Don't start a download after `expiresAt`. | Downloads |
| D12 | SHOULD | Fetch a wanted file before returning control to the model, if policy permits. A target can't be renewed. | Downloads |
| D13 | MUST NOT | Don't repeat the call automatically. | Downloads |

## Checking a target

A member whose value is `null` is absent. `_meta` is ignored. Header names are compared
without regard to case.

| Id | Level | Rule | Where |
|---|---|---|---|
| T1 | MUST | Reject a target that doesn't conform to its type: not exactly one of `url` and `path`, a required member missing, a value its type doesn't allow, or, at any depth, a member the extension doesn't define (other than `_meta` and the entries of `headers`). | Targets, 1 |
| T2 | MUST | Reject a `url` that isn't an absolute `https` URL or that contains userinfo, and a `path` outside `1*( "/" segment )`. An operator allowlist may permit `http` on loopback. | Targets, 2 |
| T3 | MUST | Reject `headers` with `Authorization`, `Cookie`, a forbidden request header, or a name or value that isn't valid HTTP. | Targets, 3 |
| T4 | MUST | On a `path` target or with `credentials: "include"`, also reject `Forwarded`, `X-Original-URL`, `X-Rewrite-URL`, the method-override headers and `X-Forwarded-*`. | Targets, 4 |
| T5 | MUST | Treat `401` and `403` as a failed transfer, and don't start authorization discovery from them. | Targets |
| T6 | MUST | Don't follow redirects. A `3xx` is a failed transfer. | Redirects |
| T7 | MUST | Over stdio, accept only `url` targets with `credentials: "omit"`. | stdio |

## Credentials, addresses and paths

| Id | Level | Rule | Where |
|---|---|---|---|
| C1 | MUST | With `include`, attach the `Authorization` credential sent on MCP requests to that address, and no other. | Credentials |
| C2 | MUST NOT | With `omit`, attach no credential, cookie, client certificate or platform authentication. | Credentials |
| C3 | MUST | Honour `include` only on a `path` target, or a `url` with the same origin as the server's canonical URI. A client that learned no canonical URI through authorization uses the MCP address. | Credentials |
| A1 | MUST | Check the address you connect to. Don't connect to one the IANA special-purpose registries mark as not globally reachable, unless an operator allowlist permits it or the target is a `path` under an `https` or loopback MCP address. | Addresses |
| A2 | MUST | Behind a forward proxy, use one that refuses those addresses after resolving the name, or reject `url` targets outside an operator allowlist. | Addresses |
| P1 | MUST (derived) | Resolve a `path` by appending it to the MCP address's path, without a doubled `/` and before its query string, which is kept. | Resolving `path` |
| P2 | MUST (derived) | If a redirect led to the MCP address, resolve against the redirect's result. | Resolving `path` |
| P3 | MUST | Reject a `path` target over `http`, unless the MCP address is on loopback or an operator allowlist permits it. | Resolving `path` |

## Security

| Id | Level | Rule | Where |
|---|---|---|---|
| X1 | MUST | Redact target URLs and target headers in logs, traces and error reports. | Security Implications |
| X2 | SHOULD | Restrict `omit` targets to an allowlist of origins where an operator can provide one. | Server-Directed Requests |
| X3 | SHOULD | Limit storage per result as well as per file. | Downloaded Files |
| X4 | SHOULD | Limit how many targets are fetched per result, and how long a transfer can run. | Downloaded Files |

## Sending files

File arguments use a local path, for example `{"file":{"localPath":"/work/receipt.pdf"}}`.
The question names the server and tool and shows every argument, each full path, its byte count and media type. Approval lets the server receive those files and designate storage for them. Files that fit the server’s combined inline limit travel in the initial call. Larger batches need the server’s upload capability. After storage accepts every file, the plugin retries once with the same arguments and the server’s request state.

At the commit above, a server asks for the bytes with an `upload_required` result that holds `uploads` and `requestState`. Later drafts put `uploads` in the `_meta` of an `input_required` result, under the extension’s identifier. The plugin takes either form. It refuses a request that has no `requestState`, that names other files than the ones it would send, or that carries `inputRequests` other than `null`. The tool did not run in that case, and nothing is sent.

Each call can send up to ten files totaling 32 MiB, or less if `MCP_FILES_MAX_MB` sets a lower limit. File types come from the filename extension, with `application/octet-stream` for unknown extensions. Before asking, the plugin checks the argument’s accepted types and size limit, then reads the file locally to compute its SHA-256 digest. It shows the full resolved path and checks the digest again before sending. UNC paths, share URLs and paths containing a `..` segment are refused. Windows also requires a verified local drive. On macOS and Linux an already mounted filesystem can have an ordinary local path. The final component must be a regular file. Hard links to regular files work. Symbolic links in the final component, devices, pipes and directories are refused. If the file changes during approval or reading, the call stops.

Uploads use the same origin, credential, socket-address and redirect checks as downloads. The plugin checks every target before transferring bytes, refuses expired targets and stops after a failed transfer. Storage may retain staged bytes. If the retry loses its response, the outcome is unknown and a new call requires fresh approval. For calls that send files, the plugin reports its own outcome and uses local fallback names for downloads so a server cannot echo file contents into the conversation.

The plugin acts as a client. Storage staging, expiry and cleanup belong to the server.
