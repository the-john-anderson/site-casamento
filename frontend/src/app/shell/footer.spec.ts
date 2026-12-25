import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Footer } from './footer';

describe('Footer', () => {
  it('leva às páginas legais', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Footer);
    fixture.detectChanges();
    const footer = (fixture.nativeElement as HTMLElement).querySelector(
      'footer[data-testid="site-footer"]',
    );
    const links = Array.from(footer?.querySelectorAll('nav a') ?? []);
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Política de Privacidade', '/privacidade'],
      ['Termos de Uso', '/termos'],
    ]);
  });
});
