"""Phone push tokens: registered after sign-in, moved to the next person on the same phone, removed on sign-out."""
from uuid import uuid4
from sqlalchemy import text
from conftest import bearer, signed_in

URL = '/api/v1/me/device-tokens'
TOKEN = 'fcm-token-' + 'a' * 60


def second(passenger):
    return {**passenger, 'email': f'{uuid4().hex}@example.com', 'phone_e164': '+9477' + str(uuid4().int % 10000000).zfill(7)}


def owners(engine, token=TOKEN):
    with engine.connect() as connection:
        return [row[0] for row in connection.execute(text('SELECT u.email FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.token=:t'), {'t': token})]


def test_a_token_is_stored_once_moves_to_the_next_person_and_is_removed_only_by_its_owner(client, passenger, postgres_engine):
    other = second(passenger)
    _, first_tokens = signed_in(client, passenger)
    _, other_tokens = signed_in(client, other)
    body = {'token': TOKEN, 'platform': 'ANDROID', 'app_version': '1.0.0'}
    assert client.put(URL, headers=bearer(first_tokens), json=body).json() == {'registered': True}
    assert client.put(URL, headers=bearer(first_tokens), json=body).status_code == 200   # the app registers on every start: still one row
    assert owners(postgres_engine) == [passenger['email']]
    client.put(URL, headers=bearer(other_tokens), json=body)   # someone else signs in on the same phone
    assert owners(postgres_engine) == [other['email']]
    client.post(URL + '/remove', headers=bearer(first_tokens), json={'token': TOKEN})   # not theirs any more: nothing happens
    assert owners(postgres_engine) == [other['email']]
    assert client.post(URL + '/remove', headers=bearer(other_tokens), json={'token': TOKEN}).status_code == 200
    assert owners(postgres_engine) == []


def test_bad_tokens_and_signed_out_requests_are_refused(client, passenger):
    _, tokens = signed_in(client, passenger)
    assert client.put(URL, headers=bearer(tokens), json={'token': 'short', 'platform': 'ANDROID'}).status_code == 422
    assert client.put(URL, headers=bearer(tokens), json={'token': TOKEN, 'platform': 'WEB'}).status_code == 422
    assert client.put(URL, json={'token': TOKEN, 'platform': 'ANDROID'}).status_code == 401
