import { useEffect } from 'react';

interface SEOHeadProps {
  title: string;
  description?: string;
  noindex?: boolean;
}

export const SEOHead: React.FC<SEOHeadProps> = ({ title, description, noindex = false }) => {
  useEffect(() => {
    document.title = title;

    const ensureMeta = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    ensureMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');

    if (description) {
      ensureMeta('name', 'description', description);
      ensureMeta('property', 'og:description', description);
    }

    ensureMeta('property', 'og:title', title);

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = window.location.origin + window.location.pathname;
  }, [title, description, noindex]);

  return null;
};
