import unittest

from economic_news import _bls_metric, _metric


class EconomicNewsMetricTests(unittest.TestCase):
    def test_cpi_is_reported_as_year_over_year_percent(self):
        meta = {"key": "cpi", "name": "CPI", "unit": "index", "group": "Inflation"}
        rows = [
            {"period": "M12", "year": "2026", "value": "325"},
            {"period": "M11", "year": "2026", "value": "324"},
        ]
        rows.extend({"period": f"M{i:02d}", "year": "2025", "value": str(300 + i)}
                    for i in range(1, 13))
        result = _bls_metric(meta, rows, "yoy")
        self.assertEqual(result["unit"], "%")
        self.assertAlmostEqual(result["actual"], (325 / 312 - 1) * 100, places=3)

    def test_payroll_metric_reports_monthly_change_not_total_level(self):
        meta = {"key": "payrolls", "name": "Payrolls", "unit": "thousand jobs", "group": "Employment"}
        rows = [
            {"period": "M12", "year": "2026", "value": "160000"},
            {"period": "M11", "year": "2026", "value": "159850"},
            {"period": "M10", "year": "2026", "value": "159700"},
        ]
        result = _bls_metric(meta, rows)
        self.assertEqual(result["actual"], 150)
        self.assertEqual(result["previous"], 150)
        self.assertEqual(result["unit"], "thousand jobs added")

    def test_fred_level_metric_keeps_previous_observation(self):
        meta = {"key": "fed_funds", "name": "Effective fed funds", "unit": "%", "group": "Interest Rates"}
        result = _metric(meta, [
            {"date": "2026-12-01", "value": 3.75},
            {"date": "2026-11-01", "value": 3.75},
        ], "FRED")
        self.assertEqual(result["actual"], 3.75)
        self.assertEqual(result["previous"], 3.75)
        self.assertEqual(result["status"], "available")


if __name__ == "__main__":
    unittest.main()
