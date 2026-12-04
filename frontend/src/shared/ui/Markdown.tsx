import { clsx } from 'clsx';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';

const MENTION_PREFIX = 'user:';

// Raw HTML is never rendered; links keep only safe protocols plus our `user:` mentions
const schema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), 'user'],
  },
};

// Stored mentions are `@[Name](user:id)`; the "@" moves into the link text so it is highlighted too
const MENTION = /@\[([^\]\n]{1,100})\]\(user:/g;

function urlTransform(url: string): string {
  return url.startsWith(MENTION_PREFIX) ? url : defaultUrlTransform(url);
}

const components: Components = {
  a({ href, children }) {
    if (href?.startsWith(MENTION_PREFIX)) {
      return (
        <span className="rounded bg-primary-50 px-0.5 font-medium text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
          {children}
        </span>
      );
    }
    if (!href) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
};

interface MarkdownProps {
  children: string;
  className?: string;
}

/** Markdown (GFM) without raw HTML; `javascript:` and other unsafe links are dropped. */
export function Markdown({ children, className }: MarkdownProps) {
  return (
    <div className={clsx('markdown', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, schema]]}
        urlTransform={urlTransform}
        components={components}
        skipHtml
      >
        {children.replace(MENTION, '[@$1](user:')}
      </ReactMarkdown>
    </div>
  );
}
