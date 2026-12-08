import { getCollection } from 'astro:content';
import { docsCheckedBadge } from '../../lib/badges';

/**
 * shields.io endpoint badge for the README: when the docs were last checked. The deploy workflow sets
 * DOCS_CHECKED_AT (YYYY-MM-DD) to the day of the last weekly AI docs check; without it, only the pages'
 * `lastVerified` dates count.
 */
export async function GET() {
	const pages = await getCollection('docs');
	const dates = pages.flatMap((page) => (page.data.lastVerified ? [page.data.lastVerified] : []));
	const aiCheck = process.env.DOCS_CHECKED_AT;
	return Response.json(docsCheckedBadge(dates, aiCheck ? new Date(aiCheck) : undefined));
}
