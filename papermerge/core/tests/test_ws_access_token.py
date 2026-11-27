from papermerge.core.routers.ws import access_token_from_websocket


class _Params(dict):
    def get(self, key, default=None):
        return super().get(key, default)


class _Socket:
    def __init__(self, query=None, headers=None, cookies=None):
        self.query_params = _Params(query or {})
        self.headers = _Params(headers or {})
        self.cookies = _Params(cookies or {})


def test_websocket_token_prefers_query_then_cookie():
    assert (
        access_token_from_websocket(
            _Socket(query={"token": "from-query"}, cookies={"access_token": "from-cookie"})
        )
        == "from-query"
    )
    assert (
        access_token_from_websocket(_Socket(cookies={"access_token": "from-cookie"}))
        == "from-cookie"
    )
    assert (
        access_token_from_websocket(
            _Socket(headers={"authorization": "Bearer from-header"})
        )
        == "from-header"
    )
    assert access_token_from_websocket(_Socket()) is None
