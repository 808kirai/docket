// The largest request body the statement upload accepts. Next's default for a server action is 1 MB, which a
// statement PDF is larger than, so next.config sets the limit from here. The statement itself is capped at
// APP_SETTINGS.statementMaxBytes; the margin is for the form fields and the multipart framing around the file.
import { APP_SETTINGS } from './app-settings';

const FORM_MARGIN_BYTES = 512 * 1024;

export const UPLOAD_BODY_LIMIT_BYTES = APP_SETTINGS.statementMaxBytes + FORM_MARGIN_BYTES;
