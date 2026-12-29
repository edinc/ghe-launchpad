import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { steps } from '../../src/data/steps';
import { videos } from '../../src/data/videos';
import { ui } from '../../src/lib/i18n';

const docs = fileURLToPath(new URL('../../src/content/docs/', import.meta.url));

interface Page {
	/** Path below the locale root, e.g. `steps/prepare.mdx`. */
	slug: string;
	lang: 'en' | 'de';
	text: string;
	frontmatter: string;
}

function walk(dir: string, extension = '.mdx'): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? walk(join(dir, entry.name), extension) : entry.name.endsWith(extension) ? [join(dir, entry.name)] : []
	);
}

const pages: Page[] = walk(docs).map((file) => {
	const rel = relative(docs, file).split('\\').join('/');
	const lang = rel.startsWith('de/') ? 'de' : 'en';
	const text = readFileSync(file, 'utf8');
	return { slug: lang === 'de' ? rel.slice(3) : rel, lang, text, frontmatter: text.split('---')[1] ?? '' };
});
const english = pages.filter((p) => p.lang === 'en');
const german = pages.filter((p) => p.lang === 'de');
const field = (page: Page, name: string) => page.frontmatter.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1]?.trim();
const twin = (page: Page) => pages.find((p) => p.slug === page.slug && p.lang !== page.lang);

describe('pages', () => {
	it('exist in English and German with the same file names', () => {
		expect(german.map((p) => p.slug).sort()).toEqual(english.map((p) => p.slug).sort());
	});

	it.each(pages)('$lang/$slug has a title, a description and a valid "last checked" date', (page) => {
		expect(field(page, 'title')).toBeTruthy();
		expect(field(page, 'description')).toBeTruthy();
		const date = field(page, 'lastVerified');
		expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		// A real calendar date: YAML would silently turn 2026-10-00 or 2026-02-30 into another day.
		const parsed = new Date(`${date}T00:00:00Z`);
		expect(Number.isNaN(parsed.getTime()) ? 'invalid' : parsed.toISOString().slice(0, 10), `${date} is not a real date`).toBe(date);
		// Not in the future anywhere on Earth (UTC+14), so a date set "today" in Europe never fails at night.
		const latest = new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);
		expect(date! <= latest, `${date} is in the future`).toBe(true);
	});

	it.each(english)('$slug was last checked on the same day in both languages', (page) => {
		expect(field(twin(page)!, 'lastVerified')).toBe(field(page, 'lastVerified'));
	});
});

describe('official documentation links', () => {
	const locales = { en: { github: 'en', microsoft: 'en-us' }, de: { github: 'de', microsoft: 'de-de' } };

	it.each(pages)('$lang/$slug links to docs in its own language', (page) => {
		// Any first path segment counts, so a link without a locale (…/enterprise-cloud@latest/…) fails too.
		for (const [, locale] of page.text.matchAll(/https:\/\/docs\.github\.com\/([^/\s)"'>]+)/g)) {
			expect(locale).toBe(locales[page.lang].github);
		}
		for (const [, locale] of page.text.matchAll(/https:\/\/learn\.microsoft\.com\/([^/\s)"'>]+)/g)) {
			expect(locale).toBe(locales[page.lang].microsoft);
		}
	});
});

const informal = /\b(du|dich|dir|dein|deine|deinen|deinem|deiner|deines)\b/gi;

describe('German style', () => {
	it.each(german)('$slug addresses the reader formally (Sie, not du)', (page) => {
		// Frontmatter included: titles, descriptions and the hero are the most visible text.
		expect(page.text.match(informal)).toBeNull();
	});

	it('UI strings and step data address the reader formally too', () => {
		const strings = [
			...Object.values(ui.de),
			...steps.flatMap((s) => [s.title.de, s.short.de, s.time.de, s.wait?.de ?? '', ...s.checks.map((c) => c.text.de)]),
			...Object.values(videos).map((v) => v.summary.de),
		];
		expect(strings.filter((text) => text.match(informal))).toEqual([]);
	});

	it('German text written into components addresses the reader formally', () => {
		// Scans the whole source; a code identifier such as `dir` would need renaming or a narrower check.
		const dir = fileURLToPath(new URL('../../src/components/', import.meta.url));
		const components = walk(dir, '.astro');
		expect(components.length).toBeGreaterThan(10);
		const offenders = components.filter((file) => readFileSync(file, 'utf8').match(informal));
		expect(offenders.map((file) => relative(dir, file))).toEqual([]);
	});
});

describe('step pages', () => {
	const stepPages = pages.filter((p) => p.slug.startsWith('steps/'));

	it('match the step list one to one', () => {
		const ids = steps.map((s) => s.id).sort();
		expect(english.filter((p) => p.slug.startsWith('steps/')).map((p) => p.slug.slice(6, -4)).sort()).toEqual(ids);
	});

	it.each(stepPages)('$lang/$slug shows its own step card and checkpoints', (page) => {
		const id = page.slug.slice(6, -4);
		const uses = (component: string) =>
			[...page.text.matchAll(new RegExp(`<${component}\\b[^>]*\\bstep="([^"]+)"`, 'g'))].map((m) => m[1]);
		expect(uses('StepIntro')).toEqual([id]);
		expect(uses('DoneWhen')).toEqual([id]);
	});
});

describe('trial signup prerequisites', () => {
	it.each(['en', 'de'] as const)('%s prepares the enterprise owner with a personal github.com account', (lang) => {
		const page = pages.find((p) => p.lang === lang && p.slug === 'steps/prepare.mdx')!;
		const ownerRow = page.text.split('\n').find((line) => /^\| Enterprise[- ]owner \|/i.test(line))!;
		expect(ownerRow).toContain(lang === 'en' ? 'a personal account on github.com' : 'ein persönliches Konto bei github.com');
	});

	it.each(['en', 'de'] as const)('%s explains signup sign-in and recovery from Page not found', (lang) => {
		const page = pages.find((p) => p.lang === lang && p.slug === 'steps/start-trial.mdx')!;
		const intro = page.text.match(/<StepIntro\b[^>]*>([\s\S]*?)<\/StepIntro>/)![1];
		expect(intro).toContain(lang === 'en' ? 'A personal account on github.com' : 'Ein persönliches Konto bei github.com');
		expect(intro).toContain(lang === 'en' ? 'free one works' : 'kostenloses Konto genügt');
		expect(intro).toContain(lang === 'en' ? 'no access' : 'keinen Zugriff');
		const firstStep = page.text.match(/^1\. (.+)$/m)![1];
		expect(firstStep).toContain(lang === 'en' ? 'Sign in to github.com with that personal account' : 'Melden Sie sich mit diesem persönlichen Konto bei github.com an');
		const troubleshooting = page.text.match(/<details>\s*<summary>[^<]*\*\*Page not found\*\*<\/summary>([\s\S]*?)<\/details>/)![1];
		expect(troubleshooting).toContain('https://github.com/signup');
		expect(troubleshooting).toContain(lang === 'en' ? 'private window' : 'privates Fenster');
		expect(troubleshooting).toContain(lang === 'en' ? 'sign in with a personal account' : 'melden Sie sich mit einem persönlichen Konto an');
	});
});

describe('setup user password email', () => {
	const wording = {
		en: {
			passwordEmail: 'email to set the password',
			welcomeEmail: 'welcome email',
			missing: 'The welcome email arrived, but not the one to set the password',
			mailboxChecks: ['spam folder', 'mail quarantine', 'mail filters'],
			contact: 'Microsoft or GitHub contact',
			setupUser: 'if you know it, the setup user `SHORTCODE_admin`',
			expired: 'The link in the email to set the password has expired',
			journey: 'within 7 days of the email to set the password',
		},
		de: {
			passwordEmail: 'E-Mail zum Festlegen des Passworts',
			welcomeEmail: 'Willkommens-E-Mail',
			missing: 'Die Willkommens-E-Mail ist da, die E-Mail zum Festlegen des Passworts aber nicht',
			mailboxChecks: ['Spam-Ordner', 'Mail-Quarantäne', 'Mailfilter'],
			contact: 'Microsoft- oder GitHub-Ansprechpartner',
			setupUser: 'falls bekannt, den Setup-Benutzer `SHORTCODE_admin`',
			expired: 'Der Link in der E-Mail zum Festlegen des Passworts ist abgelaufen',
			journey: 'innerhalb von 7 Tagen nach der E-Mail zum Festlegen des Passworts',
		},
	};
	const page = (lang: 'en' | 'de', slug: string) => pages.find((p) => p.lang === lang && p.slug === slug)!;
	const callout = (page: Page, type: string) => page.text.match(new RegExp(`<Callout type="${type}"[^>]*>([\\s\\S]*?)</Callout>`))?.[1] ?? '';
	const entry = (page: Page, summary: string) =>
		page.text.split('<details>').find((block) => block.includes(`<summary>${summary}</summary>`))?.split('</details>')[0] ?? '';

	it.each(['en', 'de'] as const)('%s step 1 names both emails and how to recognize the one with the link', (lang) => {
		const trial = page(lang, 'steps/start-trial.mdx');
		const wait = callout(trial, 'wait');
		expect(wait).toContain(wording[lang].welcomeEmail);
		expect(wait).toContain(wording[lang].passwordEmail);
		expect(wait).toContain('`support@github.com`');
		expect(wait).toContain('*[GitHub] You’ve been added as an owner of the … enterprise*');
		expect(callout(trial, 'caution')).toContain(wording[lang].passwordEmail);
		const missing = entry(trial, wording[lang].missing);
		const details = [...wording[lang].mailboxChecks, '`support@github.com`', wording[lang].contact, '`SUBDOMAIN.ghe.com`', wording[lang].setupUser];
		for (const detail of details) expect(missing).toContain(detail);
	});

	it.each(['en', 'de'] as const)('%s step 2 and the journey map point to the email to set the password', (lang) => {
		const setup = page(lang, 'steps/secure-setup-user.mdx');
		const intro = setup.text.match(/<StepIntro\b[^>]*>([\s\S]*?)<\/StepIntro>/)![1];
		expect(intro).toContain(wording[lang].passwordEmail);
		const firstStep = setup.text.match(/^1\. (.+)$/m)![1];
		expect(firstStep).toContain(wording[lang].passwordEmail);
		expect(firstStep).toContain('**Set your password**');
		expect(setup.text).toContain(`<summary>${wording[lang].expired}</summary>`);
		expect(page(lang, 'start/journey-map.mdx').text).toContain(wording[lang].journey);
	});

	it('never puts the password link or its 7 days in the welcome email', () => {
		// Checks each sentence, so even "the welcome email has no link" trips it: word such sentences without "link".
		const welcome = { en: /welcome email/i, de: /Willkommens-E-Mail/ };
		const link = { en: /\blink\b|7 days/i, de: /\bLink\b|7 Tage/ };
		const texts = [
			...pages.map((p) => ({ lang: p.lang, where: `${p.lang}/${p.slug}`, text: p.text })),
			...steps.flatMap((s) => s.checks.flatMap((c) => (['en', 'de'] as const).map((lang) => ({ lang, where: `checkpoint of ${s.id}`, text: c.text[lang] })))),
		];
		const offenders = texts.flatMap(({ lang, where, text }) =>
			text
				.split(/(?<=[.!?])\s+|\n/)
				.filter((sentence) => welcome[lang].test(sentence) && link[lang].test(sentence))
				.map((sentence) => `${where}: ${sentence}`)
		);
		expect(offenders).toEqual([]);
	});
});

describe('facts corrected by the docs check', () => {
	const read = (lang: string, slug: string) => pages.find((p) => p.lang === lang && p.slug === slug)!.text;

	it.each([
		{ lang: 'en', limit: '15,000', old: /(?<!\d)5,000/, regions: ['EU', 'Australia', 'Brazil', 'India', 'Japan', 'US'] },
		{ lang: 'de', limit: '15.000', old: /(?<!\d)5\.000/, regions: ['EU', 'Australien', 'Brasilien', 'Indien', 'Japan', 'USA'] },
	])('$lang has the current team limit and every data residency region', ({ lang, limit, old, regions }) => {
		const teams = read(lang, 'steps/teams.mdx');
		expect(teams.split(limit).length - 1).toBe(3);
		expect(teams).not.toMatch(old);
		const region = read(lang, 'steps/prepare.mdx').split('\n').find((line) => line.startsWith('- **Region:**'))!;
		for (const name of regions) expect(region).toContain(name);
	});

	it.each(['en', 'de'])('%s sends a locked-out setup user to the support form that works without single sign-on', (lang) => {
		const troubleshooting = read(lang, 'steps/secure-setup-user.mdx').split('<details>')[1].split('</details>')[0];
		expect(troubleshooting).toContain('https://support.github.com');
		expect(troubleshooting).toContain('**Can’t sign in?**');
		expect(troubleshooting).toContain('`SUBDOMAIN.ghe.com`');
	});

	it.each(['en', 'de'])('%s explains Copilot access wherever the buttons or the billing differ', (lang) => {
		const section = lang === 'en' ? '/ghe-launchpad/start/choose-your-path/#side-by-side' : '/ghe-launchpad/de/start/choose-your-path/#im-direkten-vergleich';
		for (const slug of ['steps/activate-enterprise.mdx', 'steps/enable-copilot.mdx', 'steps/assign-licenses.mdx']) {
			expect(read(lang, slug), slug).toContain(section);
		}
		expect(read(lang, 'start/choose-your-path.mdx')).toContain('**Copilot Standalone**');
		const enable = read(lang, 'steps/enable-copilot.mdx');
		expect(enable.split('\n').find((line) => line.includes('**Contact support to enable**'))).toContain('**Copilot access**');
		const budget = enable.match(/<Callout type="caution"[^>]*>([\s\S]*?)<\/Callout>/)![1];
		for (const setting of ['**AI credits paid usage**', '**Stop usage when budget limit is reached**']) expect(budget).toContain(setting);

		// Each billing model has its own click sequence; a button from the other one would leave readers stuck.
		const clicks = (heading: RegExp) => {
			const part = read(lang, 'steps/assign-licenses.mdx').split(/^## /m).find((text) => heading.test(text))!;
			return part.split('\n').filter((line) => /^\d\. /.test(line)).flatMap((line) => [...line.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]));
		};
		expect(clicks(/^.*Copilot Business/)).toEqual(['Copilot', 'Manage', 'Enterprise Teams', 'All members', 'Assign licenses', 'Add licenses']);
		expect(clicks(/^.*Copilot access/)).toEqual(['Copilot access', 'Manage', 'All members', 'Assign access', 'Review access', 'Assign access']);
	});

	it.each(['en', 'de'])('%s doesn’t claim the least restrictive Copilot policy always wins across organizations', (lang) => {
		const callout = read(lang, 'steps/enable-copilot.mdx').match(/<Callout type="note"[^>]*>([\s\S]*?)<\/Callout>/)![1];
		// Sensitive policies such as public code matching follow the most restrictive organization instead.
		expect(callout).toContain(lang === 'en' ? 'usually wins' : 'gilt meist');
		expect(callout).toContain('**Suggestions matching public code**');
		expect(callout).toContain(`https://docs.github.com/${lang}/enterprise-cloud@latest/copilot/reference/enterprise-administrators/policy-conflicts`);
	});

	it.each(['en', 'de'])('%s doesn’t offer PayPal to new signups or gh auth switch across platforms', (lang) => {
		expect(read(lang, 'steps/activate-enterprise.mdx')).not.toContain('PayPal');
		const developers = read(lang, 'steps/developer-setup.mdx');
		expect(developers).not.toContain('gh auth switch');
		expect(developers).toContain('`GH_HOST`');
	});
});

describe('videos in content', () => {
	it('only reference known videos', () => {
		const used = pages.flatMap((p) => [...p.text.matchAll(/<Video id="([^"]+)"/g)].map((m) => m[1]));
		expect(used.length).toBeGreaterThan(0);
		for (const id of used) expect(Object.keys(videos)).toContain(id);
	});
});
