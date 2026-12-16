# Signing in with a subscription instead of an API key

The question (issue #218, point 4): can this application's Studio service, a server application of
our own, authenticate its model calls with a Claude subscription (claude.ai) or a Grok
subscription, the way a coding harness signs in, instead of an API key? What follows is what the
providers' own documents say, read on 2026-12-16. Nothing is built on it.

## The answer

**Claude: no.** Anthropic's documents say that signing in with a Claude account (OAuth) is for
Anthropic's own applications, and that a developer's product, including one built on the Claude
Agent SDK, uses an API key from the Claude Console or a supported cloud provider. An application
of one's own may not offer Claude.ai login or send requests with a Free, Pro, Max or Ultra plan's
credentials.

**Grok: not offered by xAI for this.** xAI's documents say the account is shared between Grok and
the xAI API, and that their billing is separate: the API is paid for in the xAI Console, with an
API key. They describe no way for an application to sign in with a Grok subscription.

So this application takes an API key for each hosted provider, entered on the Settings page, and
that is the recommended and documented set-up ([stack.md](../stack.md#models-the-settings-page)).

## What is supported, what is not, what is unverified

| | Supported | Not supported | Unverified |
|---|---|---|---|
| Anthropic | An API key from the Claude Console, or a cloud provider's credential (Amazon Bedrock, Google Cloud, Microsoft Foundry), kept by the owner (a secrets manager, the Settings page) and billed to the key's owner | Claude.ai login offered in our application; requests sent with a Free, Pro, Max or Ultra plan's credentials; collecting or storing Claude.ai credentials or session tokens. Anthropic says it may enforce this without notice | Whether a separate agreement with Anthropic ("unless previously approved", "contact sales") would allow it: not asked |
| xAI | An API key from the xAI Console, paid with API credits | Nothing in xAI's documents describes a subscription sign-in for an application | Third-party tools describe signing in to xAI with a Grok subscription (OAuth). That route is not in xAI's own documents, so it is unofficial for us, and nothing is built on it |

The Claude Agent SDK is not a way round it: it is a different harness from Strands (Claude Code as
a library, with its own built-in tools), and its own page says it uses API key authentication for
third-party products. An owner signing in to the unmodified Claude Code program with their own
subscription, for their own use, is allowed by the same terms; that is not this service.

## Sources

- Anthropic, Claude Code documentation, [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance),
  "Authentication and credential use": OAuth is "intended exclusively for purchasers of Claude
  Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support
  ordinary use of Claude Code and other native Anthropic applications"; developers "should use API
  key authentication through Claude Console or a supported cloud provider", and "Anthropic does not
  permit third-party developers to offer Claude.ai login into their own applications, or to route
  requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users".
- Anthropic, [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview): "Unless
  previously approved, Anthropic does not allow third party developers to offer claude.ai login or
  rate limits for their products, including agents built on the Claude Agent SDK. Use the API key
  authentication methods described in the Quickstart instead."
- Anthropic, [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms) (Free,
  Pro, Max and Ultra) and [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms)
  (the API), as the legal page above names them.
- xAI, [Accounts and billing](https://docs.x.ai/developers/faq/accounts) (now served at
  docs.grok.com): "the account is shared between Grok and the Grok API. However, the billing is
  separate for Grok and Grok API"; API billing is managed in the Console.

Read again before relying on this: a provider's terms change without this file knowing.
