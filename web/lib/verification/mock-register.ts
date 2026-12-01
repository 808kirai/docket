// The mock register: 40 INVENTED people. Any likeness to a real person is by chance. Admission numbers
// start with DEMO/, so none can be a real one. The first two are the advocates the seed already has
// (db/seed/data.ts), so the register and the demo database agree.
//
// What it holds, on purpose (web/lib/verification/mock-register.test.ts checks these):
// - name clashes: 3+4 (two "J. Otieno"), 5+6 (same words, different order: only the number tells
//   them apart), 7+8+9 (one surname, three people), 10+11 (a middle name), 12+13, 36+39
// - practising status inactive (6), unknown (3)
// - not on the Roll (3): one is linked to a firm, two are not
// A person who is not in the register at all is a query that finds nothing, not an entry.
import type { RegisterEntry } from './types';

type Row = readonly [admissionNo: string, fullName: string, firm: string | null, status: 'active' | 'inactive' | 'unknown', onRoll?: false];

const ROWS: readonly Row[] = [
  ['DEMO/0001', 'Wakili Mfano', 'Mfano & Co. Advocates', 'active'],
  ['DEMO/0002', 'Wakili Kielelezo', 'Kielelezo & Co. Advocates', 'active'],
  ['DEMO/0003', 'John Otieno', 'Sampuli & Co. Advocates', 'active'],
  ['DEMO/0004', 'Jane Otieno', 'Jaribio Advocates LLP', 'active'],
  ['DEMO/0005', 'Peter Mwangi Kamau', 'Mfumo Advocates', 'active'],
  ['DEMO/0006', 'Peter Kamau Mwangi', null, 'active'],
  ['DEMO/0007', 'Achieng Wekesa', 'Nyota & Co. Advocates', 'active'],
  ['DEMO/0008', 'Brian Wekesa', null, 'active'],
  ['DEMO/0009', 'Caroline Wekesa', 'Nyota & Co. Advocates', 'inactive'],
  ['DEMO/0010', 'Mary Njeri', 'Dira Advocates', 'active'],
  ['DEMO/0011', 'Mary Njeri Kimani', null, 'active'],
  ['DEMO/0012', 'Salim Abdalla Juma', 'Bandari Advocates', 'active'],
  ['DEMO/0013', 'Saida Abdalla', null, 'active'],
  ['DEMO/0014', 'Fatuma Hassan Omar', 'Pwani Law Chambers', 'inactive'],
  ['DEMO/0015', 'Daniel Kiprop Rotich', 'Bonde Advocates', 'inactive'],
  ['DEMO/0016', 'Esther Naliaka Simiyu', null, 'inactive'],
  ['DEMO/0017', 'Hassan Ali Mohamed', 'Mto & Co. Advocates', 'inactive'],
  ['DEMO/0018', 'Lucy Wairimu Ndungu', 'Kilele Advocates', 'unknown'],
  ['DEMO/0019', 'Omar Said Bakari', null, 'unknown'],
  ['DEMO/0020', 'Rose Chebet Koech', 'Mlima Advocates', 'unknown'],
  ['DEMO/0021', 'Joseph Kamande', null, 'unknown', false],
  ['DEMO/0022', 'Nancy Adhiambo Opiyo', null, 'unknown', false],
  ['DEMO/0023', 'Wilson Mutua Kioko', 'Kioo Advocates', 'unknown', false],
  ['DEMO/0024', 'Rehema Said Mwakio', 'Taji & Co. Advocates', 'active'],
  ['DEMO/0025', 'Thomas Sang Kiplagat', 'Kilimo Advocates', 'active'],
  ['DEMO/0026', 'Wanjiru Gathoni', 'Zawadi Advocates LLP', 'active'],
  ['DEMO/0027', 'Ibrahim Noor Gedi', null, 'active'],
  ['DEMO/0028', 'Agnes Mutheu Musyoka', 'Tembo & Co. Advocates', 'active'],
  ['DEMO/0029', 'Collins Barasa Wafula', 'Mwamba Advocates', 'active'],
  ['DEMO/0030', 'Zainab Khamis Salim', null, 'active'],
  ['DEMO/0031', 'Edwin Nyamweya Ondieki', 'Kisima Advocates', 'active'],
  ['DEMO/0032', 'Beatrice Jepkemoi Tanui', null, 'active'],
  ['DEMO/0033', 'Patrick Mutiso Nzioka', 'Daraja & Co. Advocates', 'active'],
  ['DEMO/0034', 'Halima Jillo Dida', null, 'active'],
  ['DEMO/0035', 'Victor Mbugua Karanja', 'Nuru Advocates LLP', 'active'],
  ['DEMO/0036', 'Faith Akinyi Odongo', null, 'active'],
  ['DEMO/0037', 'Gideon Lekishon Saruni', 'Mto & Co. Advocates', 'active'],
  ['DEMO/0038', 'Irene Wangari Kinyua', 'Kilele Advocates', 'active'],
  ['DEMO/0039', 'Faith Anyango Odongo', null, 'inactive'],
  ['DEMO/0040', 'Eunice Moraa Nyakundi', 'Dira Advocates', 'active'],
];

export const MOCK_REGISTER: readonly RegisterEntry[] = ROWS.map(([admissionNo, fullName, firm, practisingStatus, onRoll]) => ({
  admissionNo, fullName, firm, onRoll: onRoll ?? true, practisingStatus,
}));
