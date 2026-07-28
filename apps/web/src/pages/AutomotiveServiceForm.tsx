import { Banner } from '@astryxdesign/core/Banner';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { Section } from '@astryxdesign/core/Section';
import { Selector } from '@astryxdesign/core/Selector';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Target } from '../api/client.js';
import { LinkButton } from '../components/ui.js';

export type AutomotiveMode = 'quote_collection' | 'book_appointment';

export interface AutomotiveDraft {
  mode: AutomotiveMode;
  shopIds: string[];
  title: string;
  vehicleYear: string;
  vehicleMake: string;
  vehicleModel: string;
  vehicleTrim: string;
  mileage: string;
  vin: string;
  serviceRequest: string;
  symptoms: string;
  drivability: 'drivable' | 'limited' | 'unsafe' | 'unknown';
  windowStart: string;
  windowEnd: string;
  timeOfDay: 'morning' | 'afternoon' | 'either';
  transportationNeed: 'none' | 'wait' | 'drop_off' | 'shuttle' | 'loaner';
  maxDiagnosticFeeUsd: string;
}

export const emptyAutomotiveDraft: AutomotiveDraft = {
  mode: 'quote_collection',
  shopIds: [],
  title: '',
  vehicleYear: '',
  vehicleMake: '',
  vehicleModel: '',
  vehicleTrim: '',
  mileage: '',
  vin: '',
  serviceRequest: '',
  symptoms: '',
  drivability: 'unknown',
  windowStart: '',
  windowEnd: '',
  timeOfDay: 'either',
  transportationNeed: 'none',
  maxDiagnosticFeeUsd: '0',
};

interface AutomotiveServiceFormProps {
  businesses: Target[];
  draft: AutomotiveDraft;
  onChange: (draft: AutomotiveDraft) => void;
}

export function AutomotiveServiceForm({
  businesses,
  draft,
  onChange,
}: AutomotiveServiceFormProps): JSX.Element {
  const update = (patch: Partial<AutomotiveDraft>): void => onChange({ ...draft, ...patch });
  const businessOptions = businesses.map((business) => ({
    value: business.id,
    label: `${business.name} — ${business.phoneE164}`,
  }));
  const cap = Number(draft.maxDiagnosticFeeUsd);
  const capCopy = Number.isFinite(cap) && cap >= 0 ? `$${cap.toFixed(2)}` : 'the cap you set';

  return (
    <VStack gap={4}>
      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Objective and shops</Text>
          <FormLayout>
            <Selector
              label="Objective"
              description="Collect comparable estimates or book a specific shop."
              value={draft.mode}
              onChange={(value) =>
                update({
                  mode: value as AutomotiveMode,
                  shopIds: value === 'book_appointment' ? draft.shopIds.slice(0, 1) : draft.shopIds,
                })
              }
              options={[
                { value: 'quote_collection', label: 'Collect and compare quotes' },
                { value: 'book_appointment', label: 'Book a service appointment' },
              ]}
            />
            {draft.mode === 'quote_collection' ? (
              <MultiSelector
                label="Repair shops"
                description="Choose at least two shops for a useful comparison."
                value={draft.shopIds}
                onChange={(shopIds) => update({ shopIds })}
                options={businessOptions}
                placeholder="Choose repair shops"
                triggerDisplay="labels"
                hasSearch
                hasSelectAll
                selectAllLabel="Select all shops"
                isRequired
                isDisabled={businesses.length === 0}
              />
            ) : (
              <Selector
                label="Repair shop"
                value={draft.shopIds[0] ?? ''}
                onChange={(shopId) => update({ shopIds: shopId ? [shopId] : [] })}
                options={businessOptions}
                placeholder="Choose a repair shop"
                hasSearch
                isRequired
                isDisabled={businesses.length === 0}
              />
            )}
            {businesses.length === 0 && (
              <Banner
                status="warning"
                title="No repair shops available"
                description="Add each shop and its phone number before creating this task."
                endContent={<LinkButton to="/businesses" label="Add businesses" />}
              />
            )}
            <TextInput
              label="Task title"
              description="Optional; a clear title will be generated from the vehicle and objective."
              value={draft.title}
              onChange={(title) => update({ title })}
              isOptional
            />
          </FormLayout>
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Vehicle and service request</Text>
          <FormLayout>
            <Grid columns={{ minWidth: 180, repeat: 'fit' }} gap={3}>
              <TextInput
                label="Year"
                value={draft.vehicleYear}
                onChange={(vehicleYear) => update({ vehicleYear })}
                placeholder="2021"
                isRequired
              />
              <TextInput
                label="Make"
                value={draft.vehicleMake}
                onChange={(vehicleMake) => update({ vehicleMake })}
                placeholder="Toyota"
                isRequired
              />
              <TextInput
                label="Model"
                value={draft.vehicleModel}
                onChange={(vehicleModel) => update({ vehicleModel })}
                placeholder="RAV4"
                isRequired
              />
              <TextInput
                label="Trim"
                value={draft.vehicleTrim}
                onChange={(vehicleTrim) => update({ vehicleTrim })}
                placeholder="XLE"
                isOptional
              />
            </Grid>
            <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
              <TextInput
                label="Mileage"
                value={draft.mileage}
                onChange={(mileage) => update({ mileage })}
                placeholder="42000"
                isOptional
              />
              <TextInput
                label="VIN"
                description="Optional 17-character VIN; letters I, O, and Q are not used."
                value={draft.vin}
                onChange={(vin) => update({ vin: vin.toUpperCase() })}
                placeholder="1HGBH41JXMN109186"
                isOptional
              />
            </Grid>
            <TextInput
              label="Requested service or repair"
              value={draft.serviceRequest}
              onChange={(serviceRequest) => update({ serviceRequest })}
              placeholder="Diagnose and repair front brake vibration"
              isRequired
            />
            <TextArea
              label="Symptoms and context"
              description="Include warning lights, noises, prior diagnosis, or parts already replaced."
              value={draft.symptoms}
              onChange={(symptoms) => update({ symptoms })}
              placeholder="Steering wheel shakes while braking above 45 mph; no warning lights."
              rows={4}
              isOptional
            />
            <Selector
              label="Current drivability"
              value={draft.drivability}
              onChange={(drivability) =>
                update({ drivability: drivability as AutomotiveDraft['drivability'] })
              }
              options={[
                { value: 'unknown', label: 'Unknown' },
                { value: 'drivable', label: 'Drivable normally' },
                { value: 'limited', label: 'Drivable with limitations' },
                { value: 'unsafe', label: 'May be unsafe to drive' },
              ]}
            />
          </FormLayout>
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Timing and delegated authority</Text>
          <FormLayout>
            <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
              <TextInput
                label="Window start"
                description="YYYY-MM-DD"
                value={draft.windowStart}
                onChange={(windowStart) => update({ windowStart })}
                placeholder="2026-08-03"
                isRequired
              />
              <TextInput
                label="Window end"
                description="YYYY-MM-DD"
                value={draft.windowEnd}
                onChange={(windowEnd) => update({ windowEnd })}
                placeholder="2026-08-07"
                isRequired
              />
            </Grid>
            <Grid columns={{ minWidth: 220, repeat: 'fit' }} gap={3}>
              <Selector
                label="Preferred time"
                value={draft.timeOfDay}
                onChange={(timeOfDay) =>
                  update({ timeOfDay: timeOfDay as AutomotiveDraft['timeOfDay'] })
                }
                options={[
                  { value: 'either', label: 'Either' },
                  { value: 'morning', label: 'Morning' },
                  { value: 'afternoon', label: 'Afternoon' },
                ]}
              />
              <Selector
                label="Transportation preference"
                value={draft.transportationNeed}
                onChange={(transportationNeed) =>
                  update({
                    transportationNeed:
                      transportationNeed as AutomotiveDraft['transportationNeed'],
                  })
                }
                options={[
                  { value: 'none', label: 'No preference' },
                  { value: 'wait', label: 'Wait at the shop' },
                  { value: 'drop_off', label: 'Drop off vehicle' },
                  { value: 'shuttle', label: 'Shop shuttle' },
                  { value: 'loaner', label: 'Loaner vehicle' },
                ]}
              />
            </Grid>
            {draft.mode === 'book_appointment' && (
              <TextInput
                label="Maximum diagnostic fee"
                description="USD amount the agent may accept when booking. Enter 0 to require a free diagnosis or fresh approval."
                value={draft.maxDiagnosticFeeUsd}
                onChange={(maxDiagnosticFeeUsd) => update({ maxDiagnosticFeeUsd })}
                placeholder="150"
                isRequired
              />
            )}
            <Banner
              status="warning"
              title="Authority is intentionally limited"
              description={
                draft.mode === 'quote_collection'
                  ? 'The agent will collect estimates only. It cannot book an appointment or authorize repairs, parts, teardown, payment, towing, storage, or rental charges.'
                  : `The agent may book within your requested window and accept a diagnostic fee up to ${capCopy}. It cannot authorize repairs, parts, teardown, payment, towing, storage, or rental charges.`
              }
            />
          </FormLayout>
        </VStack>
      </Section>
    </VStack>
  );
}
