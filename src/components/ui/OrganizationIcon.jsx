import { Building2, GraduationCap, Hospital, ShoppingBag } from 'lucide-react';

const icons = { college: GraduationCap, hospital: Hospital, mall: ShoppingBag };

export default function OrganizationIcon({ type }) {
  const Icon = icons[type] || Building2;
  return <span className="symbol" aria-hidden="true"><Icon size={21} strokeWidth={1.8} /></span>;
}
