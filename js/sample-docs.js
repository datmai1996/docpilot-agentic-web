/**
 * Realistic pre-loaded bureaucratic documents for 1-click Demo Mode testing.
 */

export const SAMPLE_DOCUMENTS = [
  {
    id: "de-tax",
    label: "German Tax Notice (Finanzamt)",
    badge: "TAX • CRITICAL",
    defaultLanguage: "de",
    defaultTone: "formal_appeal",
    text: `From: Finanzamt Berlin-Mitte
Subject: Einkommensteuer-Vorauszahlungsbescheid (Income Tax Prepayment Notice)
Steuernummer: 34/512/88419
Date of Issue: 2026-11-20

Notice of Quarterly Income Tax Prepayment Adjustment:
Based on estimated freelance income from the prior fiscal year, your quarterly income tax prepayment has been increased to EUR 1,480.00.

Payment Deadline: 2026-12-04 (within 14 days).
IBAN: DE89 1000 0000 0010 0015 20

Important Statutory Penalties:
Failure to pay the full amount by 2026-12-04 will trigger an automatic late payment surcharge (Säumniszuschlag) of 1% per month under § 240 AO and immediate collection enforcement.

Right of Objection (Rechtsbehelfsbelehrung):
You may file a formal written objection (Einspruch) within 1 month of notification (by 2026-12-20). Note: filing an Einspruch does NOT automatically suspend payment unless a separate stay of execution (Aussetzung der Vollziehung) is explicitly requested.

Contact: poststelle@fa-mitte.berlin.de | +49 30 9024-22000`
  },
  {
    id: "us-insurance",
    label: "Health Insurance Claim Denial",
    badge: "INSURANCE • CRITICAL",
    defaultLanguage: "en",
    defaultTone: "formal_appeal",
    text: `From: Apex Global Health Insurance — Claims Review Division
Claim #: CLM-2026-904821
Policy ID: EXP-77492-INTL
Date: November 18, 2026

EXPLANATION OF BENEFITS — CLAIM DENIED
Patient Service: Emergency Room Stabilization & Diagnostic Imaging (St. Luke's Medical Center)
Total Billed Amount: $2,340.00
Plan Paid: $0.00
Patient Responsibility: $2,340.00

Reason for Denial (Code PR-197):
Claim denied because the facility was out-of-network and no pre-authorization was obtained prior to admission. Because the provider is out-of-network, you may be subject to balance billing for the entire $2,340.00 balance.

Appeal Rights:
You have 30 days from the date of this notice (deadline: December 18, 2026) to submit a formal written internal appeal with supporting clinical documentation. Failure to submit within 30 days permanently waives internal review rights.

Submit appeals to: appeals@apexglobalhealth.example | +1 800-555-0194`
  },
  {
    id: "lease-renewal",
    label: "Lease Renewal & Rent Hike",
    badge: "RENTAL • HIGH",
    defaultLanguage: "en",
    defaultTone: "formal_appeal",
    text: `From: MetroHaven Residential Properties LLC
Contract Ref: LEASE-APT-4B-2025
Date: November 15, 2026

NOTICE OF LEASE RENEWAL & RENT ADJUSTMENT
Your current residential lease at 412 Harbor Street, Apt 4B expires on January 31, 2027.

New Monthly Rent: $2,596.00 (18% rent increase from current $2,200.00/month)
Additional Mandatory Charge: $275.00 non-refundable annual administrative and maintenance fee due upon renewal.

Silent Auto-Renewal Clause (Section 14.2):
Unless MetroHaven Residential Properties receives your written notice of non-renewal or formal objection at least 60 days prior to expiration (by December 2, 2026), this lease will automatically renew for an additional 12-month term at the new rate of $2,596.00/month plus the $275.00 non-refundable fee.

Contact: leasing@metrohaven.example | +1 415-555-0148`
  },
  {
    id: "utility-audit",
    label: "Municipal Utility Back-Billing",
    badge: "UTILITY • CRITICAL",
    defaultLanguage: "en",
    defaultTone: "clarification_inquiry",
    text: `From: Stadtwerke Municipal Energy & Water Services
Account Ref: SW-884120-EL
Case #: AUD-2026-4412
Date: 2026-11-22

RETROACTIVE METER AUDIT & BACK-BILLING NOTICE
Following an automated consumption audit for the period January 2025 – October 2026, your electricity and water account has been adjusted based on estimated consumption figures (4,920 kWh estimated).

Retroactive Amount Due: EUR 612.50
Payment Deadline: 2026-12-02 (within 10 days)

Warning of Disconnection:
If EUR 612.50 is not received by 2026-12-02, service disconnection is scheduled for 2026-12-07 with an additional EUR 95.00 reconnection penalty.

Contact: billing@stadtwerke-demo.example | +49 30 5550-8910`
  }
];
