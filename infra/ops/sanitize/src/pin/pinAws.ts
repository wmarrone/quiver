import { DescribeTaskDefinitionCommand, type ECSClient } from '@aws-sdk/client-ecs'
import { DescribeImagesCommand, type ECRClient } from '@aws-sdk/client-ecr'
import { GetParameterCommand, type SSMClient } from '@aws-sdk/client-ssm'
import { isImageMissing, type PinAws } from './pinClients.js'

const CONTAINER = 'sanitize'

/**
 * The three reads the pin check is allowed to make. A missing parameter is an
 * empty value, not a lookup failure. A missing image is null.
 */
export function pinAws(ecs: ECSClient, ecr: ECRClient, ssm: SSMClient): PinAws {
  return {
    async describeTaskDefinition(family) {
      const out = await ecs.send(new DescribeTaskDefinitionCommand({ taskDefinition: family }))
      const revision = out.taskDefinition?.revision
      const image = out.taskDefinition?.containerDefinitions?.find(
        (container) => container.name === CONTAINER,
      )?.image
      if (revision === undefined || image === undefined || image === '') return null
      return { revision: String(revision), image }
    },
    async getParameter(name) {
      try {
        const out = await ssm.send(new GetParameterCommand({ Name: name }))
        return out.Parameter?.Value ?? null
      } catch (error) {
        if (error instanceof Error && error.name === 'ParameterNotFound') return null
        throw error
      }
    },
    async describeImages(repository, digest) {
      try {
        const out = await ecr.send(
          new DescribeImagesCommand({
            repositoryName: repository,
            imageIds: [{ imageDigest: digest }],
          }),
        )
        return out.imageDetails?.[0]?.imageTags ?? []
      } catch (error) {
        if (isImageMissing(error)) return null
        throw error
      }
    },
  }
}
