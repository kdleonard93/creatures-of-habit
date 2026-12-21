import { escapeHtml } from '$lib/utils/html';
import { getCanonicalBaseUrl } from '$lib/utils/url';

const APP_NAME = 'Creatures of Habit';
const EMAIL_SUB_FOOTER = 'Building better habits, one creature at a time.';
const COMPANY = 'A Digital Dopamine App';

// Guildhall dark palette (Obsidian & Ember) matching src/app.css
export const EMAIL_COLORS = {
	canvasBg: '#0A0D14',
	cardBg: '#121824',
	surfaceBg: '#171F2E',
	border: '#242B3A',
	primary: '#E2A84B',
	primaryText: '#140F06',
	accent: '#2DD4BF',
	text: '#F1F5F9',
	body: '#CBD5E1',
	muted: '#94A3B8',
	subtle: '#64748B'
} as const;

export interface EmailCta {
	label: string;
	url: string;
	showFallbackLink?: boolean;
}

export interface EmailLayoutOptions {
	title: string;
	preheader?: string;
	eyebrow?: string;
	heading: string;
	subtitle?: string;
	/** Trusted, already-escaped HTML fragments for the email body. */
	bodyHtml: string;
	cta?: EmailCta;
	/** Trusted, already-escaped HTML for the secondary footer note inside the card. */
	footnoteHtml?: string;
}

/**
 * Renders a Guildhall-themed, table-based transactional HTML email compatible
 * with Apple Mail, iCloud Mail, Gmail, and Outlook.
 */
export function renderEmailLayout(options: EmailLayoutOptions): string {
	const baseUrl = getCanonicalBaseUrl();
	const logoUrl = escapeHtml(`${baseUrl}/logo.png`);
	const safeTitle = escapeHtml(options.title);
	const safePreheader = options.preheader ? escapeHtml(options.preheader) : '';
	const safeEyebrow = options.eyebrow ? escapeHtml(options.eyebrow) : '';
	const safeHeading = escapeHtml(options.heading);
	const safeSubtitle = options.subtitle ? escapeHtml(options.subtitle) : '';

	const ctaHtml = options.cta
		? (() => {
				const safeUrl = escapeHtml(options.cta.url);
				const safeLabel = escapeHtml(options.cta.label);
				const fallbackHtml =
					options.cta.showFallbackLink !== false
						? `
						<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 20px;">
							<tr>
								<td style="background-color: ${EMAIL_COLORS.surfaceBg}; border: 1px solid ${EMAIL_COLORS.border}; border-radius: 10px; padding: 14px 16px;">
									<p style="margin: 0 0 6px 0; color: ${EMAIL_COLORS.muted}; font-size: 12px; line-height: 1.5;">
										Button not working? Copy and paste this link into your browser:
									</p>
									<p style="margin: 0; font-size: 12px; line-height: 1.5; word-break: break-all;">
										<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color: ${EMAIL_COLORS.primary}; text-decoration: underline;">${safeUrl}</a>
									</p>
								</td>
							</tr>
						</table>`
						: '';

				return `
				<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 28px 0 8px 0;">
					<tr>
						<td align="center">
							<table role="presentation" cellpadding="0" cellspacing="0" border="0">
								<tr>
									<td align="center" bgcolor="${EMAIL_COLORS.primary}" style="background-color: ${EMAIL_COLORS.primary}; border-radius: 10px;">
										<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 14px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 15px; font-weight: 700; color: ${EMAIL_COLORS.primaryText}; text-decoration: none; border-radius: 10px;">
											${safeLabel}
										</a>
									</td>
								</tr>
							</table>
						</td>
					</tr>
				</table>${fallbackHtml}`;
			})()
		: '';

	const footnoteSection = options.footnoteHtml
		? `
		<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid ${EMAIL_COLORS.border};">
			<tr>
				<td style="padding-top: 20px; color: ${EMAIL_COLORS.muted}; font-size: 13px; line-height: 1.6;">
					${options.footnoteHtml}
				</td>
			</tr>
		</table>`
		: '';

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	<meta name="color-scheme" content="dark" />
	<meta name="supported-color-schemes" content="dark" />
	<title>${safeTitle}</title>
</head>
<body style="margin: 0; padding: 0; background-color: ${EMAIL_COLORS.canvasBg}; color: ${EMAIL_COLORS.text}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased;">
	${
		safePreheader
			? `<div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">${safePreheader}</div>`
			: ''
	}
	<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${EMAIL_COLORS.canvasBg}" style="background-color: ${EMAIL_COLORS.canvasBg}; padding: 32px 16px;">
		<tr>
			<td align="center">
				<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; background-color: ${EMAIL_COLORS.cardBg}; border: 1px solid ${EMAIL_COLORS.border}; border-radius: 14px; overflow: hidden;">
					<tr>
						<td height="3" bgcolor="${EMAIL_COLORS.primary}" style="background-color: ${EMAIL_COLORS.primary}; font-size: 0; line-height: 0;">&nbsp;</td>
					</tr>
					<tr>
						<td align="center" style="padding: 32px 32px 20px 32px; border-bottom: 1px solid ${EMAIL_COLORS.border};">
							<img src="${logoUrl}" alt="${APP_NAME}" width="56" height="56" style="display: block; width: 56px; height: 56px; margin: 0 auto 12px auto; border: 0; outline: none; text-decoration: none;" />
							<p style="margin: 0; color: ${EMAIL_COLORS.text}; font-size: 13px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">
								${APP_NAME}
							</p>
							${
								safeEyebrow
									? `<p style="margin: 10px 0 0 0;">
										<span style="display: inline-block; padding: 4px 10px; background-color: ${EMAIL_COLORS.surfaceBg}; border: 1px solid ${EMAIL_COLORS.border}; border-radius: 999px; color: ${EMAIL_COLORS.primary}; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;">${safeEyebrow}</span>
									</p>`
									: ''
							}
						</td>
					</tr>
					<tr>
						<td style="padding: 32px;">
							<h1 style="margin: 0 0 ${safeSubtitle ? '8px' : '18px'} 0; color: ${EMAIL_COLORS.text}; font-size: 22px; font-weight: 700; line-height: 1.3;">
								${safeHeading}
							</h1>
							${
								safeSubtitle
									? `<p style="margin: 0 0 20px 0; color: ${EMAIL_COLORS.muted}; font-size: 14px; line-height: 1.5;">${safeSubtitle}</p>`
									: ''
							}
							${options.bodyHtml}
							${ctaHtml}
							${footnoteSection}
						</td>
					</tr>
					<tr>
						<td align="center" style="padding: 20px 32px 26px 32px; background-color: ${EMAIL_COLORS.canvasBg}; border-top: 1px solid ${EMAIL_COLORS.border};">
							<p style="margin: 0 0 4px 0; color: ${EMAIL_COLORS.muted}; font-size: 12px; font-weight: 600;">
								${APP_NAME}
							</p>
							<p style="margin: 0 0 4px 0; color: ${EMAIL_COLORS.subtle}; font-size: 12px;">
								${EMAIL_SUB_FOOTER}
							</p>
							<p style="margin: 0; color: ${EMAIL_COLORS.subtle}; font-size: 11px;">
								${COMPANY}
							</p>
						</td>
					</tr>
				</table>
			</td>
		</tr>
	</table>
</body>
</html>`;
}
