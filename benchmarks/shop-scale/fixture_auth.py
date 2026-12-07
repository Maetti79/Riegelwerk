"""Private credentials for disposable local benchmark accounts; import without printing."""
from pathlib import Path
_ROOT=Path(__file__).parent
def login_data(number=1, fixture=None):
    if not 1 <= number <= 2000: raise ValueError('unknown fixture buyer')
    root=Path(fixture) if fixture is not None else _ROOT/'fixture'
    secret=(root/'fixture.secret').read_text().strip()
    return {'email':f'buyer{number:04d}@shop.example.test','password':f'{secret}-{number:04d}'}
