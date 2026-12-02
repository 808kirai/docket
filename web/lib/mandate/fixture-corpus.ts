// FIXTURE TEXT. Invented for the tests. It is NOT s.53 and NOT the LSK Code: it only has the shape of
// the real texts so the retrieval, citation and refusal code can be tested. The real texts come from
// Kenya Law and lsk.or.ke (see docs/legal-rules.md, R22) and are not in the repository yet.
import type { Manifest, SourceText } from './corpus';
import { sha256Of } from './corpus';

export const FIXTURE_SOURCES: SourceText[] = [
  {
    id: 'fixture-act',
    text: [
      'FIXTURE TEXT, NOT THE ACT. The Commission may receive and consider a complaint by any person about an advocate.',

      'FIXTURE TEXT, NOT THE ACT. Where the complaint discloses no substance, the Commission may dismiss it without further action.',

      'FIXTURE TEXT, NOT THE ACT. Where there is substance but no disciplinary offence, the Commission shall notify the advocate and require an answer before it investigates.',

      'FIXTURE TEXT, NOT THE ACT. Where the facts do not disclose a disciplinary offence, the Commission may advise the complainant to go to court.',
    ].join('\n\n'),
  },
  {
    id: 'fixture-code',
    text: [
      'FIXTURE TEXT, NOT THE LSK CODE. An advocate shall not hold a client money for longer than is needed for the purpose.',

      'FIXTURE TEXT, NOT THE LSK CODE. An advocate shall account to the client for every sum received on the client\'s behalf.',
    ].join('\n\n'),
  },
];

export const FIXTURE_MANIFEST: Manifest = {
  fixture: true,
  sources: FIXTURE_SOURCES.map((s) => ({
    id: s.id,
    title: 'FIXTURE (invented for tests)',
    url: 'none',
    retrievedOn: '1970-01-01',
    sha256: sha256Of(s.text),
  })),
};
