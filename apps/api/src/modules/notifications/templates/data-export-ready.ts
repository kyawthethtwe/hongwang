import { button, note, p, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** "Download your data" is ready. No file attached: the button opens the account page. */
export const render: EmailRenderer<'data-export-ready'> = (d) =>
  renderLayout({
    subject: 'Your Hongwang data is ready to download',
    preheader: `Download it from your account by ${d.until}.`,
    heading: 'Your data is ready',
    blocks: [
      p(`Hi ${d.firstName}, the copy of your data you asked for is ready. It’s a ZIP file with spreadsheets you can open in Excel, Numbers or Google Sheets.`),
      button('Download your data', d.accountUrl),
      note(`You can download it until ${d.until}. After that we delete the file. If you didn’t ask for this, change your password.`),
    ],
    footer: FOOTERS.account,
  });
