import { INDUSTRIES, organizationSchema } from '../../../shared/schemas/business';
import type { FormError } from '../../components/ui/ErrorSummary';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { fieldError, issuesToErrors } from '../../lib/form';
import { INDUSTRY_LABEL } from '../../lib/labels';

export interface WorkspaceValues {
  name: string;
  industry: string;
  description: string;
}

export const WORKSPACE_FIELDS = ['name', 'industry', 'description'] as const;

/** Checks the form with the same schema the API uses. Returns the cleaned input, or the errors to show. */
export function validateWorkspace(values: WorkspaceValues, prefix: string) {
  const parsed = organizationSchema.safeParse(values);
  return parsed.success ? { input: parsed.data, errors: [] as FormError[] } : { input: null, errors: issuesToErrors(parsed.error.issues, prefix, WORKSPACE_FIELDS) };
}

/** Name, industry and description, used when creating a workspace and in Settings. */
export function WorkspaceFields({ prefix, values, onChange, errors }: { prefix: string; values: WorkspaceValues; onChange: (next: WorkspaceValues) => void; errors: FormError[] }) {
  return (
    <>
      <Field id={`${prefix}-name`} label="Workspace name" required error={fieldError(errors, `${prefix}-name`)}>
        {(props) => <Input {...props} value={values.name} maxLength={150} onChange={(e) => onChange({ ...values, name: e.target.value })} />}
      </Field>
      <Field id={`${prefix}-industry`} label="Industry" required error={fieldError(errors, `${prefix}-industry`)}>
        {(props) => (
          <Select {...props} value={values.industry} onChange={(e) => onChange({ ...values, industry: e.target.value })}>
            <option value="">Choose an industry</option>
            {INDUSTRIES.map((industry) => (
              <option key={industry} value={industry}>
                {INDUSTRY_LABEL[industry]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field id={`${prefix}-description`} label="Description" hint="Optional. Up to 500 characters." error={fieldError(errors, `${prefix}-description`)}>
        {(props) => <Textarea {...props} rows={3} value={values.description} maxLength={500} onChange={(e) => onChange({ ...values, description: e.target.value })} />}
      </Field>
    </>
  );
}
