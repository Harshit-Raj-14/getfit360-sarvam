import { describe, expect, it } from 'vitest';
import { androidAssetLinks, appleAppSiteAssociation, joinPage } from '../src/lib/joinPage';
import { CODE_ALPHABET, codePrefix, joinUrl, newCode, normalizeCode } from '../src/lib/referral';

describe('dietitian referral codes', () => {
  it("start with the dietitian's first name in plain capitals", () => {
    expect(codePrefix('Priya Sharma')).toBe('PRIYA');
    expect(codePrefix('  rénée ')).toBe('RENEE');
    expect(codePrefix('Bartholomew')).toBe('BARTHO');
    expect(codePrefix("O'Neil")).toBe('ONEIL');
  });

  it('fall back to a plain word when there is no usable name', () => {
    expect(codePrefix(null)).toBe('DIET');
    expect(codePrefix('')).toBe('DIET');
    expect(codePrefix('J')).toBe('DIET');
    expect(codePrefix('प्रिया')).toBe('DIET');
  });

  it('end in four characters that cannot be misread', () => {
    const code = newCode('Priya');
    expect(code).toMatch(/^PRIYA-[A-Z2-9]{4}$/);
    expect(CODE_ALPHABET).not.toMatch(/[01OI]/);
    let i = 0;
    expect(newCode('Priya', () => i++)).toBe('PRIYA-ABCD');
  });

  it('are read back however they were typed', () => {
    expect(normalizeCode('PRIYA-7K3Q')).toBe('PRIYA-7K3Q');
    expect(normalizeCode(' priya 7k3q ')).toBe('PRIYA-7K3Q');
    expect(normalizeCode('priya7k3q')).toBe('PRIYA-7K3Q');
    expect(normalizeCode('PRIYA--7K3Q')).toBe('PRIYA-7K3Q');
  });

  it('turn away text that cannot be a code', () => {
    expect(normalizeCode('')).toBeNull();
    expect(normalizeCode('7K3Q')).toBeNull();
    expect(normalizeCode('P-7K3Q')).toBeNull();
    expect(normalizeCode('PR1YA-7K3Q')).toBeNull();
    expect(normalizeCode('ABCDEFGH-7K3Q')).toBeNull();
  });

  it('are shared as a link only when there is an address for it', () => {
    expect(joinUrl('https://getfit360.app', 'PRIYA-7K3Q')).toBe('https://getfit360.app/join/PRIYA-7K3Q');
    expect(joinUrl(undefined, 'PRIYA-7K3Q')).toBeNull();
  });
});

describe('the page behind a referral link', () => {
  it('shows the code to enter and a way into the app', () => {
    const page = joinPage('priya-7k3q', { appStore: 'https://apps.apple.com/app/id1' });
    expect(page.found).toBe(true);
    expect(page.html).toContain('<div class="code" id="code">PRIYA-7K3Q</div>');
    expect(page.html).toContain('href="getfit360://join/PRIYA-7K3Q"');
    expect(page.html).toContain('Get it on the App Store');
    expect(page.html).not.toContain('Google Play');
  });

  it('never puts what was in the address into the page as it was', () => {
    const page = joinPage('<script>alert(1)</script>', {});
    expect(page.found).toBe(false);
    expect(page.html).not.toContain('alert(1)');
    expect(page.html).toContain('This link is not complete');
  });

  it('runs only its own script', () => {
    const { html, csp } = joinPage('PRIYA-7K3Q', {});
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(html).toContain(`<script nonce="${nonce}">`);
  });

  it('tells the phones which app opens these links', () => {
    expect(appleAppSiteAssociation('TEAM123').applinks.details[0]).toEqual({ appIDs: ['TEAM123.com.getfit360.app'], components: [{ '/': '/join/*' }] });
    expect(androidAssetLinks('AA:BB, CC:DD')[0]?.target).toEqual({ namespace: 'android_app', package_name: 'com.getfit360.app', sha256_cert_fingerprints: ['AA:BB', 'CC:DD'] });
  });
});
