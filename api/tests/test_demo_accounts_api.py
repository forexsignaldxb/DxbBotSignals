import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from demo_accounts_api import DemoAccountReload, _private_rest, create_demo_accounts_router


class DemoAccountApiTests(unittest.TestCase):
    def test_reload_amount_uses_cents_precision_and_cap(self):
        self.assertEqual(str(DemoAccountReload(target_balance="5000.00").target_balance), "5000.00")
        with self.assertRaises(ValueError):
            DemoAccountReload(target_balance="5000.01")
        with self.assertRaises(ValueError):
            DemoAccountReload(target_balance="0")

    def test_router_exposes_member_scoped_lifecycle_routes(self):
        router = create_demo_accounts_router(lambda authorization: "verified-user")
        paths = {route.path for route in router.routes}
        self.assertEqual(paths, {
            "/v1/demo-accounts",
            "/v1/demo-accounts/default",
            "/v1/demo-accounts/{account_id}/reload",
            "/v1/demo-accounts/{account_id}/close",
        })

    def test_private_storage_fails_closed_without_service_key(self):
        with patch.dict(os.environ, {"SUPABASE_URL": "https://example.supabase.co"}, clear=False):
            with patch.dict(os.environ, {"SUPABASE_SERVICE_ROLE_KEY": ""}):
                with self.assertRaises(HTTPException) as caught:
                    _private_rest("/rest/v1/demo_accounts")
        self.assertEqual(caught.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
