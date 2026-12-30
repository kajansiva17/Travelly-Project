"""Trusted planned route measurements. Provider failures never produce zero fares."""
import logging
import time
from datetime import timedelta
from decimal import Decimal, ROUND_CEILING, ROUND_HALF_UP
from zoneinfo import ZoneInfo
import httpx
from app.core.errors import ApiError
from app.schemas.rate_schemas import ExampleTrip

ZONE = ZoneInfo('Asia/Colombo')
log = logging.getLogger('travelly.routing')
ROUTE_ATTEMPTS = 2
ROUTE_TIMEOUT = httpx.Timeout(8.0, connect=5.0)
TRANSIENT_STATUS = {429, 502, 503, 504}
MEASUREMENT_QUANTUM = Decimal('.0000000001')


def why(exc):
    """One log line for a failed provider call: status and the provider's own message (never the key)."""
    response = getattr(exc, 'response', None)
    return f'{type(exc).__name__} status={getattr(response, "status_code", None)} body={(getattr(response, "text", "") or str(exc))[:300]}'


def route_post(settings, path, payload, post=None):
    """Retry one transient provider/transport failure within the Passenger's 20-second request budget.

    Provider 4xx answers (including an unroutable point) are final and are never hidden by retrying or widening
    the provider's road-snap limit.
    """
    url = settings.routing_base_url.rstrip('/') + path
    post = post or httpx.post
    for attempt in range(ROUTE_ATTEMPTS):
        try:
            response = post(url, headers={'Authorization': settings.routing_api_key},
                            timeout=ROUTE_TIMEOUT, json=payload)
            if response.status_code not in TRANSIENT_STATUS or attempt + 1 == ROUTE_ATTEMPTS:
                response.raise_for_status()
                return response
            log.warning('transient route provider response; retrying once: status=%s', response.status_code)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
            if attempt + 1 == ROUTE_ATTEMPTS:
                raise
            log.warning('transient route provider failure; retrying once: %s', why(exc))
        time.sleep(.15)


def night_distance(km, start, seconds):
    """Integrate individual provider instruction segments over local night boundaries."""
    end = start + timedelta(seconds=float(seconds))
    cursor, night = start, Decimal('0')
    while cursor < end:
        local = cursor.astimezone(ZONE)
        boundary = local.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        part_end = min(end, boundary)
        if local.hour >= 22 or local.hour < 5:
            night += Decimal(str((part_end - cursor).total_seconds()))
        cursor = part_end
    return km * night / seconds if seconds else Decimal('0')


class HireRouting:
    def __init__(self, settings, locations):
        self.settings, self.locations = settings, locations
        # Searches can make several related route calls. Reusing TLS connections avoids a new provider connection
        # for every vehicle while keeping the credential server-side.
        self.client = httpx.Client()

    def close(self): self.client.close()

    def post(self, path, payload): return route_post(self.settings, path, payload, self.client.post)

    def unavailable(self, exc):
        """The ROUTING_UNAVAILABLE error. Outside production the provider's own answer is appended so a developer sees the real cause on screen."""
        message = 'A trustworthy route price is unavailable. Please try again or request an Owner quote.'
        # The provider answers 404 / code 2010 when a chosen point has no road within its snap limit (a pin dropped in a field or on the sea).
        # Trying again cannot help, so say what to do. The snap limit itself is never widened: a fare is only given for a point on the road network.
        response = getattr(exc, 'response', None)
        if getattr(response, 'status_code', None) == 404 and '"code":2010' in (getattr(response, 'text', '') or '').replace(' ', ''):
            message = 'We could not find a road near one of your places. Move the map pin onto a road, or choose a nearby town, and try again.'
        if getattr(self.settings, 'environment', 'production') != 'production': message += ' [dev detail: ' + why(exc)[:260] + ']'
        return ApiError(503, 'ROUTING_UNAVAILABLE', message)

    def road_km(self, stops):
        """Road distance of the whole stop chain in km, or None when it cannot be measured (the price step then reports the real problem).
        One directions call per distinct chain; the answer is kept in memory so a search does not spend the free routing quota again."""
        for stop in stops: self.locations.verify(stop.place)
        if not self.settings.routing_api_key: return None
        coordinates = [[float(s.place.longitude), float(s.place.latitude)] for s in stops]
        key = tuple((round(c[0], 5), round(c[1], 5)) for c in coordinates)
        cache = self.__dict__.setdefault('_road_km_cache', {})
        if key in cache: return cache[key]
        try:
            response = self.post('/openrouteservice/v2/directions/driving-car/geojson',
                                 {'coordinates': coordinates, 'instructions': False})
            km = Decimal(str(response.json()['features'][0]['properties']['summary']['distance'])) / 1000
            if not km.is_finite() or km < 0: return None
        except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, ArithmeticError) as exc:
            log.warning('road distance check failed: %s', why(exc))
            return None
        if len(cache) >= 300: cache.pop(next(iter(cache)))
        cache[key] = km
        return km

    def travel_seconds(self, origin, destination, profile='driving-car'):
        """Road travel time between two trusted coordinates, or None when reachability cannot be established."""
        if not self.settings.routing_api_key:
            return None
        coordinates = [[float(origin[1]), float(origin[0])], [float(destination[1]), float(destination[0])]]
        key = (profile, *(round(value, 5) for point in coordinates for value in point))
        cache = self.__dict__.setdefault('_travel_seconds_cache', {})
        if key in cache:
            return cache[key]
        try:
            response = self.post('/openrouteservice/v2/directions/' + profile + '/geojson',
                                 {'coordinates': coordinates, 'instructions': False})
            seconds = Decimal(str(response.json()['features'][0]['properties']['summary']['duration']))
            if not seconds.is_finite() or seconds < 0:
                return None
        except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, ArithmeticError) as exc:
            log.warning('pickup reachability check failed: %s', why(exc))
            return None
        if len(cache) >= 500:
            cache.pop(next(iter(cache)))
        cache[key] = seconds
        return seconds

    def estimate_hours(self, itinerary):
        """Hours the whole trip is expected to take: driving time of the stop chain plus the planned waits, rounded up to 0.01 h.
        Used when the Passenger does not state service hours (one-day trips). One cached directions call, so a search spends the free quota once."""
        for stop in itinerary.stops: self.locations.verify(stop.place)
        if not self.settings.routing_api_key:
            raise ApiError(503, 'ROUTING_NOT_CONFIGURED', 'Trip pricing needs the configured route service. Request a quote once route measurements are available.')
        coordinates = [[float(s.place.longitude), float(s.place.latitude)] for s in itinerary.stops]
        key = tuple((round(c[0], 5), round(c[1], 5)) for c in coordinates)
        cache = self.__dict__.setdefault('_duration_cache', {})
        if key not in cache:
            try:
                response = self.post('/openrouteservice/v2/directions/driving-car/geojson',
                                     {'coordinates': coordinates, 'instructions': False})
                seconds = Decimal(str(response.json()['features'][0]['properties']['summary']['duration']))
                if not seconds.is_finite() or seconds <= 0: raise ValueError()
            except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, ArithmeticError) as exc:
                log.warning('route duration estimate failed: %s', why(exc))
                raise self.unavailable(exc) from None
            if len(cache) >= 300: cache.pop(next(iter(cache)))
            cache[key] = seconds
        hours = (cache[key] / Decimal('3600') + sum((s.wait_minutes for s in itinerary.stops), Decimal('0')) / Decimal('60')) / len(itinerary.service_hours)   # per booked day
        return hours.quantize(Decimal('0.01'), rounding=ROUND_CEILING)

    def measure(self, itinerary, profile):
        for stop in itinerary.stops: self.locations.verify(stop.place)
        if not self.settings.routing_api_key:
            raise ApiError(503, 'ROUTING_NOT_CONFIGURED', 'Trip pricing needs the configured route service. Request a quote once route measurements are available.')
        try:
            response = self.post('/openrouteservice/v2/directions/' + profile + '/geojson',
                                 {'coordinates': [[float(s.place.longitude), float(s.place.latitude)] for s in itinerary.stops],
                                  'instructions': True})
            route = response.json()['features'][0]
            segments = route['properties']['segments']
            if len(segments) != len(itinerary.stops) - 1: raise ValueError()
            geometry = route['geometry']['coordinates']
            if not geometry or len(geometry) > 100000: raise ValueError()
            return self.from_segments(itinerary, segments, geometry)
        except ApiError: raise
        except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, ArithmeticError) as exc:
            log.warning('route measurement failed: %s', why(exc))
            raise self.unavailable(exc) from None

    def from_segments(self, itinerary, segments, geometry):
        distance = night = waiting = Decimal('0')
        cursor = itinerary.start_at
        auto = itinerary._auto   # hours not stated by the Passenger: the window is whatever this vehicle's own route measurement needs
        waiting_periods = []
        for i, stop in enumerate(itinerary.stops):
            minutes = stop.wait_minutes
            if minutes and not stop.overnight_rest:
                remaining = minutes
                while remaining:
                    hours = Decimal(str((cursor - itinerary.start_at).total_seconds())) / Decimal('3600')
                    day = int(hours // 24); offset = hours - day * 24
                    duration = min(remaining, (24 - offset) * 60)
                    waiting_periods.append({'day': day, 'start_hour': str(offset), 'minutes': str(duration)})
                    remaining -= duration; cursor += timedelta(minutes=float(duration))
                waiting += minutes
            else:
                cursor += timedelta(minutes=float(minutes))
            if i == len(segments): break
            segment = segments[i]
            steps = segment['steps']
            if not steps: raise ValueError()
            step_total = sum((Decimal(str(s['distance'])) for s in steps), Decimal('0'))
            if abs(step_total - Decimal(str(segment['distance']))) > Decimal('2'): raise ValueError()
            for step in steps:
                km = Decimal(str(step['distance'])) / 1000
                seconds = Decimal(str(step['duration']))
                if not km.is_finite() or not seconds.is_finite() or km < 0 or seconds < 0 or (km > 0 and seconds == 0): raise ValueError()
                movement_end = cursor + timedelta(seconds=float(seconds))
                check = cursor
                while check < movement_end:
                    elapsed = Decimal(str((check - itinerary.start_at).total_seconds())) / Decimal('3600')
                    day = int(elapsed // 24)
                    if auto: break
                    if day >= len(itinerary.service_hours): raise ValueError()
                    window_end = itinerary.start_at + timedelta(hours=24*day + float(itinerary.service_hours[day]))
                    if check >= window_end or (movement_end > window_end and itinerary.service_hours[day] < 24):
                        raise ApiError(422, 'ITINERARY_TIME_CONFLICT', 'Route travel falls outside the booked service hours. Add an explicit rest stop or adjust the service windows.')
                    check = min(movement_end, window_end)
                distance += km; night += night_distance(km, cursor, seconds)
                cursor += timedelta(seconds=float(seconds))
        hours = itinerary.service_hours
        if auto:
            days = len(itinerary.service_hours)
            used = (Decimal(str((cursor - itinerary.start_at).total_seconds())) / Decimal('3600') / days).quantize(Decimal('0.01'), rounding=ROUND_CEILING)
            if used > 24:
                raise ApiError(422, 'TRIP_TOO_LONG_FOR_BOOKED_DAYS', 'This trip needs more time than the booked days allow. Add more days.')
            hours = [max(used, Decimal('0.01'))] * days
        elif cursor > itinerary.requested_end():
            raise ApiError(422, 'ITINERARY_TIME_CONFLICT', 'The trusted route and stops exceed the booked service windows. Allow enough time for the itinerary.')
        try:
            # A partial night segment can produce a repeating Decimal. Keep the contracted maximum ten decimal
            # places instead of misreporting valid evening routes as itinerary-time conflicts.
            usage = ExampleTrip.model_validate({
                'distance_km': format(distance.quantize(MEASUREMENT_QUANTUM, rounding=ROUND_HALF_UP), 'f'),
                'night_km': format(night.quantize(MEASUREMENT_QUANTUM, rounding=ROUND_HALF_UP), 'f'),
                'waiting_minutes': str(waiting),
                'service_hours': [str(h) for h in hours], 'overnight_stays': (len(hours) - 1) if auto else sum(s.overnight_rest for s in itinerary.stops),
                'waiting_periods': waiting_periods if itinerary.method == 'DAY_HIRE' else []})
        except ValueError:
            raise ApiError(422, 'ITINERARY_TIME_CONFLICT', 'Planned waiting must fit the booked service windows. Review the stop times.') from None
        return {'usage': usage, 'end_at': cursor, 'geometry': geometry, 'source': 'openrouteservice', 'measured_at': itinerary.start_at.isoformat()}
