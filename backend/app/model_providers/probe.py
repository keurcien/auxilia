"""Provider key probes — "does this provider accept the key we hold?".

Pure helpers (no DB), like the MCP connectivity probes: one cheap,
authenticated, read-only request per provider, against an endpoint that
costs nothing and generates nothing. The answer is a status, never an
exception — a setup screen shows it next to the provider. Neither the key
nor the provider's response body is ever echoed back.
"""

from dataclasses import dataclass
from enum import Enum

import httpx

from app.model_providers.catalog import GOOGLE_ADC_SENTINEL, provider_api_keys


_TIMEOUT_SECONDS = 8.0

# Google has two APIs a key may belong to. The Gemini API's model list refuses
# a Vertex AI (express mode) key, and Vertex AI's model list refuses every API
# key, so a key the first refuses gets a second opinion from the one Vertex
# endpoint that reads keys without generating: counting a prompt's tokens.
_VERTEX_COUNT_TOKENS_URL = (
    "https://aiplatform.googleapis.com/v1/publishers/google/models/"
    "gemini-2.5-flash:countTokens"
)
_COUNT_TOKENS_BODY = {"contents": [{"role": "user", "parts": [{"text": "hi"}]}]}


class ProviderKeyStatus(str, Enum):
    valid = "valid"
    # The provider answered and refused the key.
    invalid = "invalid"
    # No answer we can read a verdict from: network error, timeout, 5xx.
    unreachable = "unreachable"
    # No key in the environment for this provider.
    unconfigured = "unconfigured"
    # A key (or credentials) exists but we have no probe for it.
    unchecked = "unchecked"


@dataclass(frozen=True)
class _Probe:
    """One authenticated GET. `rejected` lists the statuses that mean the
    provider read the key and refused it."""

    url: str
    rejected: frozenset[int] = frozenset({401, 403})

    def headers(self, api_key: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {api_key}"}


class _AnthropicProbe(_Probe):
    def headers(self, api_key: str) -> dict[str, str]:
        return {"x-api-key": api_key, "anthropic-version": "2023-06-01"}


class _GoogleProbe(_Probe):
    def headers(self, api_key: str) -> dict[str, str]:
        # In a header, not the query string, so the key stays out of URL logs.
        return {"x-goog-api-key": api_key}


_PROBES: dict[str, _Probe] = {
    "openai": _Probe("https://api.openai.com/v1/models"),
    "anthropic": _AnthropicProbe("https://api.anthropic.com/v1/models?limit=1"),
    "deepseek": _Probe("https://api.deepseek.com/models"),
    # The Gemini API answers a bad key with 400 (API_KEY_INVALID), not 401.
    "google": _GoogleProbe(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        rejected=frozenset({400, 401, 403}),
    ),
    # /models is public on OpenRouter; /key is the endpoint that reads the key.
    "openrouter": _Probe("https://openrouter.ai/api/v1/key"),
}


@dataclass(frozen=True)
class ProviderKeyCheck:
    status: ProviderKeyStatus
    # A short, safe explanation for the admin (never the key or a response body).
    detail: str | None = None


async def check_provider_key(provider: str) -> ProviderKeyCheck:
    """Probe `provider` with the key configured for it, if any."""
    api_key = provider_api_keys().get(provider)
    if not api_key:
        return ProviderKeyCheck(ProviderKeyStatus.unconfigured)
    if provider == "google" and api_key == GOOGLE_ADC_SENTINEL:
        return ProviderKeyCheck(
            ProviderKeyStatus.unchecked,
            "Uses Google application default credentials (Vertex AI).",
        )
    probe = _PROBES.get(provider)
    if probe is None:
        return ProviderKeyCheck(ProviderKeyStatus.unchecked)

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
            response = await client.get(probe.url, headers=probe.headers(api_key))
            if provider == "google" and response.status_code in probe.rejected:
                second = await client.post(
                    _VERTEX_COUNT_TOKENS_URL,
                    headers=probe.headers(api_key),
                    json=_COUNT_TOKENS_BODY,
                )
                if second.is_success:
                    response = second
    except httpx.HTTPError as exc:
        return ProviderKeyCheck(
            ProviderKeyStatus.unreachable,
            f"Could not reach the provider ({type(exc).__name__}).",
        )

    if response.status_code in probe.rejected:
        return ProviderKeyCheck(
            ProviderKeyStatus.invalid, "The provider rejected the API key."
        )
    if response.is_success:
        return ProviderKeyCheck(ProviderKeyStatus.valid)
    return ProviderKeyCheck(
        ProviderKeyStatus.unreachable,
        f"The provider answered HTTP {response.status_code}.",
    )
