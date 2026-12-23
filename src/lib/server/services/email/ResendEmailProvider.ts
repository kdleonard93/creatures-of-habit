import { Resend } from 'resend';
import type { EmailProvider, EmailOptions } from '$lib/types';

export class ResendEmailProvider implements EmailProvider {
	private resend: Resend | null = null;

	constructor(apiKey: string | undefined) {
		if (apiKey) {
			this.resend = new Resend(apiKey);
		} else {
			console.warn('Resend API key not provided to ResendEmailProvider');
		}
	}

	isConfigured(): boolean {
		return this.resend !== null;
	}

	async sendEmail(options: EmailOptions): Promise<{ success: boolean; error?: string }> {
		if (!this.resend) {
			console.warn('Resend client not initialized - email not sent');
			return { success: false, error: 'Email service not configured' };
		}

		try {
			const payload =
				options.html !== undefined
					? {
							from: options.from,
							to: options.to,
							subject: options.subject,
							html: options.html,
							...(options.text !== undefined ? { text: options.text } : {}),
							...(options.replyTo !== undefined ? { replyTo: options.replyTo } : {})
						}
					: {
							from: options.from,
							to: options.to,
							subject: options.subject,
							text: options.text as string,
							...(options.replyTo !== undefined ? { replyTo: options.replyTo } : {})
						};

			const { error } = await (options.idempotencyKey
				? this.resend.emails.send(payload, { idempotencyKey: options.idempotencyKey })
				: this.resend.emails.send(payload));

			// The Resend SDK resolves with `{ data, error }` instead of throwing on
			// API level failures, so a present error must be surfaced. See
			// docs/audit-backlog.md A-4.
			if (error) {
				console.error('Resend rejected the email:', error);
				const message =
					typeof error === 'string' ? error : error.message || 'Failed to send email';
				return { success: false, error: message };
			}

			return { success: true };
		} catch (error) {
			console.error('Failed to send email via Resend:', error);
			return { success: false, error: 'Failed to send email' };
		}
	}
}
