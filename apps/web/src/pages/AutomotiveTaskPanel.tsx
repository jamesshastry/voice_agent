import { Banner } from '@astryxdesign/core/Banner';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../api/client.js';
import { StatusBadge } from '../components/ui.js';

interface AutomotiveParams {
  mode?: string;
  vehicle?: {
    year?: number;
    make?: string;
    model?: string;
    trim?: string;
    mileage?: number;
    vin?: string;
  };
  dateWindow?: { start?: string; end?: string };
  timeOfDay?: string;
  transportationNeed?: string;
  maxDiagnosticFeeUsd?: number;
}

interface ShopResponse {
  outcome?: string;
  estimate?: {
    type?: string;
    lowUsd?: number;
    highUsd?: number;
    diagnosticFeeUsd?: number;
    partsUsd?: number;
    laborUsd?: number;
    taxesAndFeesUsd?: number;
    taxesIncluded?: boolean;
    warranty?: string;
    validUntil?: string;
  };
  appointment?: {
    scheduledAt?: string;
    confirmationNumber?: string;
    dropOffInstructions?: string;
    transportation?: string;
  };
  earliestAvailability?: string;
  approvalRequired?: boolean;
  approvalReason?: string;
  notes?: string;
}

interface AutomotiveResult {
  shops?: Array<{
    targetId?: string;
    shopName?: string;
    status?: string;
    response?: ShopResponse | null;
  }>;
}

export function AutomotiveTaskPanel({ task }: { task: Task }): JSX.Element {
  const params = parseJson<AutomotiveParams>(task.params) ?? {};
  const result = parseJson<AutomotiveResult>(task.resultStructured) ?? {};
  const vehicle = params.vehicle;
  const vehicleLabel = vehicle
    ? [vehicle.year, vehicle.make, vehicle.model, vehicle.trim].filter(Boolean).join(' ')
    : 'Vehicle details unavailable';
  const cap = params.maxDiagnosticFeeUsd;

  return (
    <VStack gap={4}>
      <Section padding={4}>
        <VStack gap={3}>
          <Text type="label">Automotive request</Text>
          <MetadataList columns="multi" label={{ position: 'top' }}>
            <MetadataListItem label="Objective">{formatEnum(params.mode)}</MetadataListItem>
            <MetadataListItem label="Vehicle">
              {vehicleLabel || 'Vehicle details unavailable'}
            </MetadataListItem>
            <MetadataListItem label="Mileage">
              {vehicle?.mileage === undefined
                ? 'Not provided'
                : `${vehicle.mileage.toLocaleString()} miles`}
            </MetadataListItem>
            <MetadataListItem label="Preferred window">
              {params.dateWindow?.start && params.dateWindow?.end
                ? `${params.dateWindow.start} to ${params.dateWindow.end}`
                : 'Not provided'}
            </MetadataListItem>
            <MetadataListItem label="Preferred time">
              {formatEnum(params.timeOfDay)}
            </MetadataListItem>
            <MetadataListItem label="Transportation">
              {formatEnum(params.transportationNeed)}
            </MetadataListItem>
          </MetadataList>
          <Banner
            status="warning"
            title="Delegated authority"
            description={
              params.mode === 'quote_collection'
                ? 'This task collected information only. No appointment, repairs, parts, teardown, payment, towing, storage, or rental charges were authorized.'
                : `The agent may accept a diagnostic fee up to ${cap === undefined ? 'the configured cap' : formatUsd(cap)} when booking. Repairs, parts, teardown, payment, towing, storage, and rental charges remain unauthorized.`
            }
          />
        </VStack>
      </Section>

      {result.shops && result.shops.length > 0 && (
        <Section padding={4}>
          <VStack gap={3}>
            <Text type="label">Shop outcomes</Text>
            {result.shops.map((shop, index) => (
              <VStack key={shop.targetId ?? `${shop.shopName}-${index}`} className="row-surface" gap={3}>
                <HStack gap={3} align="center" wrap="wrap">
                  <StackItem size="fill">
                    <Text weight="semibold">{shop.shopName ?? 'Repair shop'}</Text>
                  </StackItem>
                  <StatusBadge status={(shop.response?.outcome ?? shop.status ?? 'unknown').toUpperCase()} />
                </HStack>
                {shop.response ? (
                  <ShopResponseDetails response={shop.response} />
                ) : (
                  <Text type="supporting">No structured response was captured from this shop.</Text>
                )}
              </VStack>
            ))}
          </VStack>
        </Section>
      )}
    </VStack>
  );
}

function ShopResponseDetails({ response }: { response: ShopResponse }): JSX.Element {
  const estimate = response.estimate;
  const appointment = response.appointment;
  return (
    <VStack gap={3}>
      <MetadataList columns="multi" label={{ position: 'top' }}>
        <MetadataListItem label="Estimate">{formatEstimate(estimate)}</MetadataListItem>
        <MetadataListItem label="Diagnostic fee">
          {estimate?.diagnosticFeeUsd === undefined
            ? 'Not disclosed'
            : formatUsd(estimate.diagnosticFeeUsd)}
        </MetadataListItem>
        <MetadataListItem label="Parts">
          {estimate?.partsUsd === undefined ? 'Not itemized' : formatUsd(estimate.partsUsd)}
        </MetadataListItem>
        <MetadataListItem label="Labor">
          {estimate?.laborUsd === undefined ? 'Not itemized' : formatUsd(estimate.laborUsd)}
        </MetadataListItem>
        <MetadataListItem label="Taxes and fees">
          {formatTaxesAndFees(estimate)}
        </MetadataListItem>
        <MetadataListItem label={appointment ? 'Appointment' : 'Earliest availability'}>
          {appointment?.scheduledAt ?? response.earliestAvailability ?? 'Not provided'}
        </MetadataListItem>
        <MetadataListItem label="Warranty">
          {estimate?.warranty ?? 'Not provided'}
        </MetadataListItem>
        {appointment?.confirmationNumber && (
          <MetadataListItem label="Confirmation">
            {appointment.confirmationNumber}
          </MetadataListItem>
        )}
        {appointment?.transportation && (
          <MetadataListItem label="Transportation">
            {appointment.transportation}
          </MetadataListItem>
        )}
        {appointment?.dropOffInstructions && (
          <MetadataListItem label="Drop-off instructions">
            {appointment.dropOffInstructions}
          </MetadataListItem>
        )}
        {estimate?.validUntil && (
          <MetadataListItem label="Estimate valid until">{estimate.validUntil}</MetadataListItem>
        )}
      </MetadataList>
      {response.approvalRequired && (
        <Banner
          status="warning"
          title="Your approval is required"
          description={response.approvalReason ?? 'The shop requested terms outside delegated authority.'}
        />
      )}
      {response.notes && <Text type="supporting">{response.notes}</Text>}
    </VStack>
  );
}

function formatEstimate(estimate: ShopResponse['estimate']): string {
  if (!estimate) return 'Not provided';
  if (estimate.lowUsd !== undefined && estimate.highUsd !== undefined) {
    return `${formatUsd(estimate.lowUsd)}–${formatUsd(estimate.highUsd)} (${formatEnum(estimate.type)})`;
  }
  const amount = estimate.lowUsd ?? estimate.highUsd;
  if (amount !== undefined) return `${formatUsd(amount)} (${formatEnum(estimate.type)})`;
  return formatEnum(estimate.type);
}

function formatTaxesAndFees(estimate: ShopResponse['estimate']): string {
  if (!estimate) return 'Not disclosed';
  if (estimate.taxesAndFeesUsd !== undefined) {
    return `${formatUsd(estimate.taxesAndFeesUsd)}${estimate.taxesIncluded === true ? ' (included)' : estimate.taxesIncluded === false ? ' (additional)' : ''}`;
  }
  return estimate.taxesIncluded ? 'Included; amount not itemized' : 'Not disclosed';
}

function formatEnum(value: string | undefined): string {
  if (!value) return 'Not provided';
  return value
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function parseJson<T>(value: string | null | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
