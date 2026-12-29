export interface CompanyProfileContract {
  id: string;
  companyName: string;
  shortName: string | null;
  taxCode: string | null;
  address: string | null;
  mobiPhone: string | null;
  email: string | null;
  note: string | null;
  logo: string | null;
  documentLogo: string | null;
  extraData: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}
