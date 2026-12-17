import { formatDay } from "@/lib/dates";

type Props = {
  employee: {
    employee_id: string | null;
    email: string | null;
    start_date: string;
    phone: string | null;
    notes: string | null;
  };
  github: string | null;
};

/** An employee's record for someone who can only view the project. */
export function EmployeeDetails({ employee, github }: Props) {
  const details = [
    ["Employee ID", employee.employee_id],
    ["Email", employee.email],
    ["Start date", formatDay(employee.start_date)],
    ["Phone", employee.phone],
    ["GitHub", github],
    ["Notes", employee.notes],
  ];
  return (
    <dl className="grid max-w-xl gap-x-6 gap-y-3 sm:grid-cols-[8rem_1fr]">
      {details.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground max-sm:-mb-2">{label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-line">{value || <span className="text-muted-foreground">None</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
