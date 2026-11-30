from hypothesis import HealthCheck, settings

# Same examples on every run, so a failure in CI can be reproduced on a laptop.
settings.register_profile(
    "docsvc",
    derandomize=True,
    deadline=None,
    suppress_health_check=[HealthCheck.too_slow],
)
settings.load_profile("docsvc")
