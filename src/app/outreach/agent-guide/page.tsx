import type { Metadata } from 'next';
import SiteLayout from '@/app/(site)/layout';
import { CodeBlock, DocLayout, DocSection, PageHero } from '@/components/site/Doc';
import { GUIDE } from '@/lib/outreach/guide';

export const metadata: Metadata = {
  title: 'Agent guide',
  description: 'How an agent checks and fills the RADAR outreach log.',
};

const [intro, ...parts] = GUIDE.trim().split('\n## ');
const lead = intro.split('\n\n')[1];
const sections = parts.map((part) => {
  const [head, ...blocks] = part.split(/\n\n+/);
  const [title, endpoint] = head.split(': ');
  return { id: title.toLowerCase().replace(/\W+/g, '-'), title, endpoint, blocks };
});

/** The guide's own few marks: an indented block is code, "- " and "1. " are lists, the rest is a paragraph. */
function Block({ text }: { text: string }) {
  if (text.startsWith('    ')) return <CodeBlock label="EXAMPLE">{text.replace(/^ {4}/gm, '').trimEnd()}</CodeBlock>;
  const items = text.split('\n').map((l) => l.replace(/^(- |\d+\. )/, ''));
  const list = 'space-y-3 pl-5 break-words marker:text-phosphor';
  if (text.startsWith('- '))
    return (
      <ul className={list + ' list-disc'}>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    );
  if (text.startsWith('1. '))
    return (
      <ol className={list + ' list-decimal'}>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ol>
    );
  return <p className="break-words">{text}</p>;
}

// Outside the (site) group so that its folder sits beside the log's own page, in the same frame as the other public pages.
export default function AgentGuidePage() {
  return (
    <SiteLayout>
      <PageHero
        command="curl /api/outreach/guide"
        title="AGENT GUIDE"
        lead={lead}
        meta={[
          ['BEFORE', 'CHECK'],
          ['AFTER', 'LOG'],
          ['LIMIT', '60 / MIN'],
          ['DELETE', 'NEVER'],
        ]}
      />
      <DocLayout toc={sections.map((s) => ({ id: s.id, label: s.title.toUpperCase().replace(/\W+/g, '_') }))}>
        {sections.map((s, i) => (
          <DocSection
            key={s.id}
            id={s.id}
            index={String(i + 1).padStart(2, '0')}
            kicker={s.endpoint ?? 'OUTREACH_LOG'}
            title={s.title}
          >
            {s.blocks.map((b) => (
              <Block key={b} text={b} />
            ))}
          </DocSection>
        ))}
      </DocLayout>
    </SiteLayout>
  );
}
