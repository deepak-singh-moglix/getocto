import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Seo } from '../seo';

@Component({
  selector: 'octo-how',
  imports: [RouterLink],
  template: `
    <section class="hero">
      <div class="wrap narrow center">
        <h1>How OCTO works on a construction site</h1>
        <p class="lead">No training sessions, no app downloads. Here is what a normal day looks like.</p>
      </div>
    </section>
    <section style="padding-top:0">
      <div class="wrap narrow">
        <div class="grid steps" style="gap:34px">
          @for (s of steps; track s.t) {
            <div class="step">
              <h2 style="font-size:1.35rem">{{ s.t }}</h2>
              <p class="muted">{{ s.d }}</p>
            </div>
          }
        </div>
      </div>
    </section>
    <section class="alt">
      <div class="wrap narrow">
        <h2 class="center">A day on site with OCTO</h2>
        <div class="table-scroll">
          <table class="cmp">
            <thead>
              <tr>
                <th>Time</th>
                <th>What happens</th>
              </tr>
            </thead>
            <tbody>
              @for (d of day; track d[0]) {
                <tr>
                  <td>
                    <b>{{ d[0] }}</b>
                  </td>
                  <td style="color:inherit;font-weight:400">{{ d[1] }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="center" style="margin-top:30px"><a class="btn btn-lg" routerLink="/contact">Book a free demo</a></p>
      </div>
    </section>
  `,
})
export class HowItWorksPage {
  readonly steps = [
    {
      t: 'Owner adds sites and people',
      d: 'Send OCTO your site names and share your supervisors’, dealers’ and subcontractors’ contacts. Each one gets a WhatsApp welcome note explaining what to send.',
    },
    { t: 'Cash handed over is recorded', d: '“Sunil ko 20000 diye Jhatikara” — the engineer is notified and their site cash balance starts.' },
    {
      t: 'The team sends what they already send',
      d: 'Expenses as voice notes or bill photos, UPI screenshots, challan photos, haazri group photos and evening progress.',
    },
    {
      t: 'OCTO checks and confirms',
      d: 'Dealers confirm deliveries, site engineers verify subcontractor work, and suspicious entries are flagged to the owner.',
    },
    { t: 'Owner gets the picture', d: 'A daily summary at 7 PM, instant answers in chat, client RA bills on request and a web dashboard with CSV export.' },
  ];
  readonly day: [string, string][] = [
    ['9:00 AM', 'OCTO asks each site for the haazri photo. Attendance and location are recorded.'],
    ['All day', 'Spends, UPI payments and deliveries are sent as they happen. Dealers confirm on WhatsApp.'],
    ['6:00 PM', 'Supervisors send the day’s work, labour count and two photos.'],
    ['7:00 PM', 'Untagged UPI payments are listed; the owner gets the day’s summary PDF.'],
    ['Monday', 'Rental reminders: equipment on hire and the rent it has run up.'],
  ];
  constructor() {
    const seo = inject(Seo);
    seo.set({
      title: 'How It Works – Construction Site Ledger on WhatsApp | OCTO',
      description:
        'Set up OCTO in a day: add sites and people, your team keeps using WhatsApp, and you get a 7 PM summary, dealer confirmations and fraud alerts.',
      path: '/how-it-works',
      jsonLd: [
        seo.breadcrumbs([
          { name: 'Home', path: '/' },
          { name: 'How it works', path: '/how-it-works' },
        ]),
        {
          '@type': 'HowTo',
          name: 'How to set up OCTO for a construction site',
          step: this.steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.t, text: s.d })),
        },
      ],
    });
  }
}
