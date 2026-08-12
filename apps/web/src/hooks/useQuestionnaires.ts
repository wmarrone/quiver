import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  CreateQuestionnaireDraftRequest,
  QuestionnaireAnswers,
  SubmitTestQuestionnaireRequest,
} from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'

export function useQuestionnairesList() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['questionnaires'],
    queryFn: () => client.questionnaires.list(),
  })
}

export function useQuestionnaireDetail(slug: string, version: number) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['questionnaires', slug, version],
    queryFn: () => client.questionnaires.get(slug, version),
    enabled: slug.length > 0 && version > 0,
  })
}

export function useQuestionnaireResponses(slug: string, includeTest = true) {
  const client = useApiClient()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['questionnaires', slug, 'responses', { includeTest, orgSlug }],
    queryFn: () => client.questionnaires.listResponses(slug, { includeTest, orgSlug: orgSlug! }),
    enabled: slug.length > 0 && orgSlug != null && orgSlug.length > 0,
  })
}

export function useQuestionnaireResponse(id: number) {
  const client = useApiClient()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['questionnaires', 'responses', id, orgSlug],
    queryFn: () => client.questionnaires.getResponse(id, orgSlug!),
    enabled: id > 0 && orgSlug != null && orgSlug.length > 0,
  })
}

export function usePublishQuestionnaire() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (slug: string) => client.questionnaires.publish(slug),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['questionnaires'] }),
  })
}

export function useDeprecateQuestionnaire() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, version }: { slug: string; version: number }) =>
      client.questionnaires.deprecate(slug, version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['questionnaires'] }),
  })
}

export function useCreateQuestionnaireDraft() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateQuestionnaireDraftRequest) => client.questionnaires.createDraft(body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['questionnaires'] }),
  })
}

export function useSubmitTestQuestionnaire(slug: string, version: number) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (answers: QuestionnaireAnswers) =>
      client.questionnaires.submitTestResponse(slug, version, {
        answers,
      } satisfies SubmitTestQuestionnaireRequest),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['questionnaires', slug, 'responses'] })
    },
  })
}

export function useDeleteTestResponse() {
  const client = useApiClient()
  const qc = useQueryClient()
  const orgSlug = useActiveOrgSlug()
  return useMutation({
    mutationFn: (id: number) => {
      if (orgSlug == null || orgSlug.length === 0) {
        return Promise.reject(new Error('Organization context is required'))
      }
      return client.questionnaires.deleteTestResponse(id, orgSlug)
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['questionnaires'] }),
  })
}

export function useCreateTestAssignment() {
  const client = useApiClient()
  return useMutation({
    mutationFn: (input: {
      definitionSlug: string
      definitionVersion?: number
      surface?: 'care' | 'apex'
    }) =>
      client.questionnaires.createTestAssignment({
        definitionSlug: input.definitionSlug,
        definitionVersion: input.definitionVersion,
        surface: input.surface,
      }),
  })
}
