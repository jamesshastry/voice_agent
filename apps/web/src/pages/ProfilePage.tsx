import { useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Section } from '@astryxdesign/core/Section';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Credentials, type User } from '../api/client.js';
import { PageHeader } from '../components/ui.js';

export function ProfilePage(): JSX.Element {
  const [user, setUser] = useState<User | null>(null);
  const [creds, setCreds] = useState<Credentials>({});
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.me().then(({ user, credentials }) => {
      setUser(user);
      setCreds(credentials ?? {});
    });
  }, []);

  const save = async (): Promise<void> => {
    try {
      setError(null);
      await api.updateCredentials(creds);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(String(err));
    }
  };

  if (!user) {
    return (
      <VStack gap={4}>
        <PageHeader title="My profile" description="Loading profile and credential defaults." />
        <Text type="supporting">Loading profile...</Text>
      </VStack>
    );
  }

  return (
    <VStack gap={5}>
      <PageHeader
        title="My profile"
        description="Identity and appointment credentials used by phone playbooks."
      />

      {error && <Banner status="error" title="Profile was not saved" description={error} />}
      {saved && <Banner status="success" title="Profile saved" description="Credential defaults are ready for future playbooks." isDismissable />}

      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Operator identity</Text>
          <FormLayout>
            <TextInput label="Name" value={user.name} onChange={() => undefined} isDisabled />
            <TextInput label="Phone" value={user.phoneE164} onChange={() => undefined} isDisabled />
          </FormLayout>
          <Text type="supporting">
            Name and phone are seeded from environment configuration in v1. Multi-user editing belongs in v2.
          </Text>
        </VStack>
      </Section>

      <Section padding={4}>
        <VStack gap={4}>
          <Text type="large">Credentials vault</Text>
          <Text type="supporting">
            Appointment playbooks use these values when an office asks for them on a call. Storage is plain in v1;
            encryption at rest is a v2 requirement.
          </Text>
          <FormLayout>
            <TextInput
              label="Date of birth"
              description="Use ISO format, for example 1990-04-15."
              value={creds.dob ?? ''}
              onChange={(value) => setCreds({ ...creds, dob: value })}
              isOptional
            />
            <TextInput
              label="Insurance provider"
              value={creds.insuranceProvider ?? ''}
              onChange={(value) => setCreds({ ...creds, insuranceProvider: value })}
              isOptional
            />
            <TextInput
              label="Insurance member ID"
              value={creds.insuranceMemberId ?? ''}
              onChange={(value) => setCreds({ ...creds, insuranceMemberId: value })}
              isOptional
            />
            <TextInput
              label="Default reason for visit"
              value={creds.defaultReasonForVisit ?? ''}
              onChange={(value) => setCreds({ ...creds, defaultReasonForVisit: value })}
              isOptional
            />
          </FormLayout>
          <Button label="Save credentials" variant="primary" clickAction={save} />
        </VStack>
      </Section>
    </VStack>
  );
}
