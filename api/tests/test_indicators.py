import unittest

from indicators import supertrend


class SupertrendTests(unittest.TestCase):
    def _candles(self, count=40):
        candles = []
        price = 100.0
        for i in range(count):
            open_price = price
            close = price + 0.35
            candles.append({
                "open": open_price,
                "high": close + 0.25,
                "low": open_price - 0.25,
                "close": close,
                "tick_volume": 100,
            })
            price = close
        return candles

    def test_default_configuration_is_atr_20_factor_2(self):
        result = supertrend(self._candles())
        self.assertEqual(result["period"], 20)
        self.assertEqual(result["multiplier"], 2.0)
        self.assertIsNotNone(result["value"])
        self.assertIsNotNone(result["atr"])

    def test_insufficient_history_returns_unknown(self):
        result = supertrend(self._candles(19))
        self.assertIsNone(result["value"])
        self.assertEqual(result["direction"], "UNKNOWN")
        self.assertEqual(result["period"], 20)

    def test_custom_parameters_are_respected(self):
        result = supertrend(self._candles(), period=10, multiplier=3.0)
        self.assertEqual(result["period"], 10)
        self.assertEqual(result["multiplier"], 3.0)

    def test_invalid_parameters_are_rejected(self):
        with self.assertRaises(ValueError):
            supertrend(self._candles(), period=0, multiplier=2.0)
        with self.assertRaises(ValueError):
            supertrend(self._candles(), period=20, multiplier=0)


if __name__ == "__main__":
    unittest.main()
