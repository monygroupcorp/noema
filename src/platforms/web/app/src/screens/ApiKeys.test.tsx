import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiKeysDetail } from './ApiKeys';

const render = (anon: boolean) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ApiKeysDetail anon={anon} />
    </MemoryRouter>,
  );

describe('API keys pane', () => {
  it('offers a signed-in account the mint button and the consumer-terms line', () => {
    const html = render(false);
    expect(html).toContain('Mint key');
    // Covered by the consumer terms, never the B2B agreement.
    expect(html).toContain('href="/legal/terms"');
    expect(html).not.toMatch(/api-terms|Customer Agreement/);
    expect(html).toContain('spends your own credits');
  });

  it('tells an anonymous visitor a key needs an account, and offers no mint', () => {
    const html = render(true);
    expect(html).not.toContain('Mint key');
    expect(html).toContain('needs one');
  });
});
