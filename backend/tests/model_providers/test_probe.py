import httpx
import pytest

from app.model_providers import probe
from app.model_providers.catalog import GOOGLE_ADC_SENTINEL
from app.model_providers.probe import ProviderKeyStatus, check_provider_key


@pytest.fixture
def provider(monkeypatch):
    """Configure provider keys and answer the probe's request with `handler`.
    Returns the requests the probe sent."""

    def configure(keys: dict[str, str], handler) -> list[httpx.Request]:
        sent: list[httpx.Request] = []

        def record(request: httpx.Request) -> httpx.Response:
            sent.append(request)
            return handler(request)

        real_client = httpx.AsyncClient
        monkeypatch.setattr(probe, "provider_api_keys", lambda: keys)
        monkeypatch.setattr(
            probe.httpx,
            "AsyncClient",
            lambda **kwargs: real_client(
                transport=httpx.MockTransport(record), **kwargs
            ),
        )
        return sent

    return configure


async def test_a_provider_without_a_key_is_unconfigured_and_not_called(provider):
    sent = provider({}, lambda _: httpx.Response(200))

    check = await check_provider_key("openai")

    assert check.status is ProviderKeyStatus.unconfigured
    assert sent == []


@pytest.mark.parametrize(
    ("name", "header", "value"),
    [
        ("openai", "authorization", "Bearer sk-test"),
        ("deepseek", "authorization", "Bearer sk-test"),
        ("openrouter", "authorization", "Bearer sk-test"),
        ("anthropic", "x-api-key", "sk-test"),
        ("google", "x-goog-api-key", "sk-test"),
    ],
)
async def test_an_accepted_key_is_valid_and_sent_in_the_providers_header(
    provider, name, header, value
):
    sent = provider({name: "sk-test"}, lambda _: httpx.Response(200, json={}))

    check = await check_provider_key(name)

    assert check.status is ProviderKeyStatus.valid
    assert len(sent) == 1
    assert sent[0].method == "GET"
    assert sent[0].headers[header] == value
    # The key travels in a header, never in the URL.
    assert "sk-test" not in str(sent[0].url)


@pytest.mark.parametrize(("name", "code"), [("openai", 401), ("google", 400)])
async def test_a_refused_key_is_invalid_without_echoing_the_response(
    provider, name, code
):
    provider(
        {name: "sk-secret"},
        lambda _: httpx.Response(code, json={"error": "bad key sk-secret"}),
    )

    check = await check_provider_key(name)

    assert check.status is ProviderKeyStatus.invalid
    assert "sk-secret" not in (check.detail or "")


async def test_a_server_error_is_unreachable_not_invalid(provider):
    provider({"anthropic": "sk-test"}, lambda _: httpx.Response(503))

    check = await check_provider_key("anthropic")

    assert check.status is ProviderKeyStatus.unreachable
    assert "503" in (check.detail or "")


async def test_a_network_failure_is_unreachable(provider):
    def fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route", request=request)

    provider({"deepseek": "sk-test"}, fail)

    check = await check_provider_key("deepseek")

    assert check.status is ProviderKeyStatus.unreachable


async def test_google_default_credentials_are_not_probed(provider):
    sent = provider({"google": GOOGLE_ADC_SENTINEL}, lambda _: httpx.Response(200))

    check = await check_provider_key("google")

    assert check.status is ProviderKeyStatus.unchecked
    assert sent == []


async def test_a_provider_without_a_probe_is_unchecked(provider):
    sent = provider({"xiaomi": "sk-test"}, lambda _: httpx.Response(200))

    check = await check_provider_key("xiaomi")

    assert check.status is ProviderKeyStatus.unchecked
    assert sent == []


async def test_a_google_key_only_vertex_ai_accepts_is_valid(provider):
    def answer(request: httpx.Request) -> httpx.Response:
        on_vertex = request.url.host == "aiplatform.googleapis.com"
        return httpx.Response(200 if on_vertex else 401, json={})

    sent = provider({"google": "AQ.vertex-express-key"}, answer)

    check = await check_provider_key("google")

    assert check.status is ProviderKeyStatus.valid
    assert [r.url.host for r in sent] == [
        "generativelanguage.googleapis.com",
        "aiplatform.googleapis.com",
    ]
    assert sent[1].url.path.endswith(":countTokens")
    assert "AQ.vertex-express-key" not in str(sent[1].url)


async def test_a_google_key_both_apis_refuse_is_invalid(provider):
    sent = provider({"google": "AQ.revoked-key"}, lambda _: httpx.Response(401))

    check = await check_provider_key("google")

    assert check.status is ProviderKeyStatus.invalid
    assert len(sent) == 2
