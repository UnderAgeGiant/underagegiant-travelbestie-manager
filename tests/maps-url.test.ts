import { isGoogleMapsUrl, normalizeLodgingUrl } from '../src/lib/maps-url';

describe('isGoogleMapsUrl', () => {
  it.each([
    'https://maps.app.goo.gl/AbC123',
    'https://goo.gl/maps/xyz',
    'https://www.google.com/maps/place/Cafe+de+Flore/@48.85,2.33,17z',
    'https://google.cl/maps?q=Santiago',
    'https://www.google.com.ar/maps/search/?api=1&query=x',
    'https://maps.google.com/?q=Paris',
    'https://maps.google.co.uk/maps?q=London',
  ])('accepts %s', url => expect(isGoogleMapsUrl(url)).toBe(true));

  it.each([
    'http://maps.google.com/?q=Paris',          // not https
    'javascript:alert(1)',
    'https://google.com.evil.io/maps',
    'https://evil.io/?u=https://maps.app.goo.gl/x',
    'https://www.google.com/search?q=maps',     // google.com but not /maps
    'https://goo.gl/abc',                       // goo.gl but not /maps
    'https://maps.app.goo.gl.evil.io/x',
    'not a url',
    '',
  ])('rejects %s', url => expect(isGoogleMapsUrl(url)).toBe(false));
});

describe('normalizeLodgingUrl', () => {
  it.each([
    ['', ''],
    ['   ', ''],
    ['https://booking.com/x', 'https://booking.com/x'],
    ['HTTP://hotel.cl', 'HTTP://hotel.cl'],
    ['www.booking.com/x', 'https://www.booking.com/x'],
    ['  booking.com  ', 'https://booking.com'],
    ['javascript:alert(1)', ''],
    ['JavaScript:alert(1)', ''],
    ['file:///etc/passwd', ''],
    ['data:text/html,x', ''],
    ['mailto:a@b.cl', ''],
    ['booking.com:443/hotel/x', 'https://booking.com:443/hotel/x'],
    ['hotel.cl:8080', 'https://hotel.cl:8080'],
    ['javascript:1', 'https://javascript:1'],
  ])('normalizeLodgingUrl(%j) → %j', (input, out) => expect(normalizeLodgingUrl(input)).toBe(out));
});
