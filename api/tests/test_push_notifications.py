import unittest
from unittest.mock import patch

import push_notifications as push


class PushNotificationTests(unittest.TestCase):
    def test_register_rejects_malformed_expo_token(self):
        with self.assertRaises(ValueError):
            push.register_device("owner-id", "not-a-push-token")

    @patch.object(push, "_rest", return_value=[{"id": "device-id"}])
    def test_register_accepts_expo_token(self, rest):
        result = push.register_device("owner-id", "ExpoPushToken[abcdefghijklmnopqrstuvwxyz123456]")
        self.assertTrue(result["registered"])
        rest.assert_called_once()

    @patch.object(push, "_rest", return_value=[])
    def test_preferences_default_to_enabled(self, rest):
        self.assertEqual(push.get_preferences("owner-id"), push.DEFAULT_PREFERENCES)

    @patch.object(push, "_send", return_value=1)
    @patch.object(push, "_rest")
    def test_event_is_deduplicated_before_sending(self, rest, send):
        rest.return_value = []
        accepted = push.send_signal_event(
            "new_signal", "signal-id:new_signal", "New signal", "EURUSD BUY",
            signal_id="00000000-0000-0000-0000-000000000001",
        )
        self.assertEqual(accepted, 0)
        send.assert_not_called()
        rest.assert_called_once()

    @patch.object(push, "_send", return_value=1)
    @patch.object(push, "_rest")
    def test_new_signal_sends_to_enabled_devices(self, rest, send):
        rest.side_effect = [
            [{"event_key": "signal-id:new_signal"}],
            [{"expo_push_token": "ExpoPushToken[abcdefghijklmnopqrstuvwxyz123456]", "preferences": {"new_signal": True}}],
        ]
        accepted = push.send_signal_event(
            "new_signal", "signal-id:new_signal", "New signal", "EURUSD BUY",
            signal_id="00000000-0000-0000-0000-000000000001",
        )
        self.assertEqual(accepted, 1)
        send.assert_called_once()
        message = send.call_args.args[0][0]
        self.assertEqual(message["data"]["signalId"], "00000000-0000-0000-0000-000000000001")
        self.assertEqual(message["channelId"], "trading-signals")


if __name__ == "__main__":
    unittest.main()
