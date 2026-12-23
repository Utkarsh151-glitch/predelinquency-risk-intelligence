from app.config import HIGH_RISK, MEDIUM_RISK, risk_level


def test_a_customer_on_a_cut_off_gets_the_higher_band():
    assert risk_level(HIGH_RISK) == "HIGH" and risk_level(HIGH_RISK - 1e-9) == "MEDIUM"
    assert risk_level(MEDIUM_RISK) == "MEDIUM" and risk_level(MEDIUM_RISK - 1e-9) == "LOW"
