import sqlite3
from pathlib import Path

sql_path = Path(__file__).parents[1] / 'migrations' / '0001_v5_schema.sql'
db = sqlite3.connect(':memory:')
db.executescript(sql_path.read_text())

expected_tables = {
    'admins',
    'admin_sessions',
    'settings',
    'plans',
    'visitors',
    'provider_configs',
    'verification_stages',
    'verification_sessions',
    'verifications',
    'payments',
    'payment_events',
    'keys',
    'telegram_users',
    'telegram_sessions',
    'telegram_link_tokens',
    'telegram_updates',
    'notifications',
    'audit_logs',
    'rate_limits',
}

actual_tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
missing = expected_tables - actual_tables
assert not missing, f'Missing tables: {missing}'

plans = db.execute('SELECT slug, kind FROM plans').fetchall()
assert len(plans) >= 3, f'Expected seeded plans, got {plans}'

providers = db.execute('SELECT adapter_type FROM provider_configs').fetchall()
assert len(providers) >= 3, f'Expected seeded providers, got {providers}'

print(f'PASS: V5 schema validated ({len(actual_tables)} tables, {len(plans)} plans, {len(providers)} provider templates).')
