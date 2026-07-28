import type { ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Link as RouterLink } from 'react-router-dom';

export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  meta?: ReactNode;
}): JSX.Element {
  return (
    <HStack align="start" gap={4} wrap="wrap">
      <StackItem size="fill">
        <VStack gap={1}>
          <Heading level={1}>{title}</Heading>
          {description && (
            <Text type="supporting" display="block" textWrap="pretty">
              {description}
            </Text>
          )}
          {meta}
        </VStack>
      </StackItem>
      {actions}
    </HStack>
  );
}

export function ErrorBanner({
  title = 'Something went wrong',
  error,
  action,
}: {
  title?: string;
  error: string | null;
  action?: ReactNode;
}): JSX.Element | null {
  if (!error) return null;
  return (
    <Banner
      status="error"
      title={title}
      description={readableError(error)}
      endContent={action}
    />
  );
}

export function EmptyPanel({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}): JSX.Element {
  return (
    <EmptyState
      headingLevel={2}
      isCompact
      title={title}
      description={description}
      actions={actions}
    />
  );
}

export function StatGrid({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Grid columns={{ minWidth: 160, repeat: 'fit' }} gap={3}>
      {children}
    </Grid>
  );
}

export function Stat({
  label,
  value,
  description,
}: {
  label: string;
  value: ReactNode;
  description?: string;
}): JSX.Element {
  return (
    <VStack gap={0.5} className="metric">
      <Text type="supporting" display="block">
        {label}
      </Text>
      <Text type="large" display="block" hasTabularNumbers>
        {value}
      </Text>
      {description && (
        <Text type="supporting" display="block" maxLines={2}>
          {description}
        </Text>
      )}
    </VStack>
  );
}

export function StatusBadge({ status }: { status: string }): JSX.Element {
  return <Badge variant={badgeVariant(status)} label={formatStatus(status)} />;
}

export function LabeledStatus({ status }: { status: string }): JSX.Element {
  const variant = dotVariant(status);
  return (
    <HStack gap={2} align="center" wrap="nowrap">
      <StatusDot
        variant={variant}
        label={`${formatStatus(status)} status`}
        isPulsing={variant === 'accent'}
      />
      <Text type="supporting">{formatStatus(status)}</Text>
    </HStack>
  );
}

export function RouteLink({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <RouterLink className="route-link" to={to}>
      {children}
    </RouterLink>
  );
}

export function LinkButton({
  to,
  label,
}: {
  to: string;
  label: string;
}): JSX.Element {
  return (
    <RouterLink className="link-button" to={to}>
      {label}
    </RouterLink>
  );
}

export function readableError(error: string): string {
  return error.replace(/^Error:\s*/, '').replace(/^API\s+/, 'API request failed: ');
}

export function formatStatus(status: string): string {
  return status
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function badgeVariant(status: string): 'neutral' | 'info' | 'success' | 'warning' | 'error' {
  if (['COMPLETED', 'RESPONDED', 'QUOTE_PROVIDED', 'APPOINTMENT_BOOKED'].includes(status)) return 'success';
  if (['FAILED', 'UNREACHABLE', 'OPTED_OUT', 'CANCELLED'].includes(status)) return 'error';
  if (['AWAITING_RESPONSES', 'PENDING', 'NEEDS_APPROVAL'].includes(status)) return 'warning';
  if (['RUNNING', 'CONTACTING'].includes(status)) return 'info';
  return 'neutral';
}

function dotVariant(status: string): 'success' | 'warning' | 'error' | 'accent' | 'neutral' {
  if (['COMPLETED', 'RESPONDED'].includes(status)) return 'success';
  if (['FAILED', 'UNREACHABLE', 'OPTED_OUT', 'CANCELLED'].includes(status)) return 'error';
  if (['AWAITING_RESPONSES', 'PENDING'].includes(status)) return 'warning';
  if (['RUNNING', 'CONTACTING'].includes(status)) return 'accent';
  return 'neutral';
}

export function ConfirmDeleteButton({
  label,
  confirmation,
  onConfirm,
}: {
  label: string;
  confirmation: string;
  onConfirm: () => void | Promise<void>;
}): JSX.Element {
  return (
    <Button
      label={label}
      variant="destructive"
      clickAction={async () => {
        if (!confirm(confirmation)) return;
        await onConfirm();
      }}
    />
  );
}
