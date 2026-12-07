// Every raw code an officer can see has a label key in en.json and sw.json. The lists here are the codes;
// a test checks that each one has its label in both languages.
import { CASE_STATUSES } from '../rules/constants';
import { ROUTES } from '../rules/constants';

export const ROUTE_CODES = ROUTES;
export const STATUS_CODES = CASE_STATUSES;
export const DEADLINE_KINDS = ['advocate_response', 'fee_note_6d', 'instalment', 'reminder'] as const;
export const DEADLINE_STATUSES = ['open', 'met', 'overdue', 'cancelled'] as const;
export const DRAFT_STATUSES = ['draft', 'approved', 'issued'] as const;
export const AUDIT_ENTITIES = ['cases', 'drafts', 'deadlines', 'review_decisions', 'ledger_lines', 'ai_suggestions'] as const;

export const statusKey = (status: string) => `officer.status.${status}`;
export const routeKey = (route: string) => `officer.route.${route}`;
export const deadlineKindKey = (kind: string) => `officer.deadline.${kind}`;
export const deadlineStatusKey = (status: string) => `officer.deadline_status.${status}`;
export const draftStatusKey = (status: string) => `officer.draft.status.${status}`;
/** An audit entity with no label of its own shows the generic word, never the table name. */
export const auditEntityKey = (entity: string) => ((AUDIT_ENTITIES as readonly string[]).includes(entity) ? `officer.audit.entity.${entity}` : 'officer.audit.entity.other');
