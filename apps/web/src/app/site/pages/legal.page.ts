import { Component, computed, inject, input, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';

@Component({
  selector: 'octo-legal',
  imports: [RouterLink],
  template: `
    <section>
      <div class="wrap narrow prose">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a routerLink="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">{{ doc().title }}</span>
        </nav>
        <h1>{{ doc().title }}</h1>
        <p class="meta-line">Last updated: {{ doc().updated }}</p>
        @for (s of doc().sections; track s.h) {
          <h2>{{ s.h }}</h2>
          @for (p of s.p; track p) {
            <p>{{ p }}</p>
          }
        }
        <p>Questions? <a routerLink="/contact">Contact us</a>.</p>
      </div>
    </section>
  `,
})
export class LegalPage implements OnInit {
  readonly kind = input<'privacy' | 'terms'>('privacy');
  private readonly seo = inject(Seo);
  readonly doc = computed(() => LEGAL[this.kind()]);
  ngOnInit() {
    const d = this.doc();
    this.seo.set({ title: `${d.title} | OCTO`, description: d.description, path: `/${this.kind()}` });
  }
}

const LEGAL = {
  privacy: {
    title: 'Privacy Policy',
    updated: '12 December 2026',
    description: 'How OCTO collects, uses and protects information sent on WhatsApp and through this website.',
    sections: [
      {
        h: 'Who we are',
        p: [
          'OCTO is a WhatsApp-based bookkeeping assistant for construction contractors. Site owners, site engineers, material dealers and subcontractors message OCTO to record site expenses, cash advances, UPI payments, material deliveries, attendance and work progress.',
        ],
      },
      {
        h: 'Information we collect',
        p: [
          'WhatsApp details: your phone number, WhatsApp profile name and the messages you send to OCTO (text, voice notes, photos and documents).',
          'Business records you send: amounts, payees, UPI transaction references, bills, delivery challans, site names, labour counts, attendance photos and progress notes.',
          'Directory information: names and phone numbers of supervisors, dealers and subcontractors that a company owner adds.',
          'Website enquiries: the details you enter in our demo form (name, mobile number, company, city, number of sites, role and message).',
        ],
      },
      {
        h: 'How we use it',
        p: [
          'To understand your messages and record them in your company’s site ledger; to reply, ask follow-up questions and send scheduled reminders and summaries; to detect duplicate bills, reused payment references and unusual rates and alert the company owner privately; and to respond to demo requests.',
          'Messages and photos may be processed by AI service providers solely to interpret them. We do not use your data for advertising and we do not sell it.',
        ],
      },
      {
        h: 'Who can see your data',
        p: [
          'Records belong to the company you work with. The company owner can see the ledger, payments, deliveries and alerts for their company. Supervisors see their own sites and balances. Dealers and subcontractors see only their own deliveries, work and statements.',
          'Messages are delivered through Meta’s WhatsApp Business Platform, which is subject to Meta’s own terms and privacy policy.',
        ],
      },
      {
        h: 'Cookies and storage',
        p: [
          'The public website does not use advertising or tracking cookies. Signed-in areas (dashboard and console) keep a login token in your browser’s local storage to keep you signed in.',
        ],
      },
      {
        h: 'Storage and retention',
        p: [
          'Data is stored in secured cloud databases. Financial records are kept while the company uses OCTO and as long as needed for accounting purposes, unless deletion is requested.',
        ],
      },
      {
        h: 'Your choices',
        p: [
          'You can stop using OCTO at any time by not messaging it. To access, correct or delete your data, contact us through the contact page or on WhatsApp.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    updated: '12 December 2026',
    description: 'The terms for using OCTO, the WhatsApp-first site ledger for construction businesses.',
    sections: [
      {
        h: 'The service',
        p: [
          'OCTO helps construction businesses record site expenses, payments, material deliveries, labour and progress from WhatsApp messages, and produces summaries, statements and bills from those records.',
        ],
      },
      {
        h: 'Your account and your team',
        p: [
          'The company owner decides who is added to OCTO and is responsible for having the consent of the people they add. Each user is responsible for the accuracy of what they send.',
        ],
      },
      {
        h: 'Records and reports',
        p: [
          'OCTO interprets messages automatically and may occasionally misread them. Entries can be corrected or undone. Summaries, RA bills and statements are aids for your business; please review them before relying on them for payments, tax or contractual purposes.',
        ],
      },
      { h: 'Acceptable use', p: ['Do not use OCTO to send unlawful content, to impersonate others, or to attempt to access another company’s data.'] },
      {
        h: 'Third-party services',
        p: ['OCTO relies on Meta’s WhatsApp Business Platform, cloud hosting and AI service providers. Their availability and terms also apply.'],
      },
      { h: 'Changes', p: ['We may update these terms as the service evolves. The date at the top shows the latest version.'] },
    ],
  },
} as const;
