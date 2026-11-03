import { describe, expect, it } from 'vitest'
import { pinAws } from './pinAws.js'

function clients(
  ecs: (command: object) => Promise<unknown>,
  ecr: (command: object) => Promise<unknown>,
  ssm: (command: object) => Promise<unknown>,
) {
  return pinAws({ send: ecs } as never, { send: ecr } as never, { send: ssm } as never)
}

describe('pinAws', () => {
  it('reads the sanitize image, treats a missing parameter as empty, and returns image tags', async () => {
    const aws = clients(
      async () => ({
        taskDefinition: {
          revision: 3,
          containerDefinitions: [{ name: 'other' }, { name: 'sanitize', image: 'img:v1' }],
        },
      }),
      async () => ({ imageDetails: [{ imageTags: ['v1'] }] }),
      async () => ({ Parameter: { Value: 'steady' } }),
    )
    expect(await aws.describeTaskDefinition('quiver-sanitize')).toEqual({
      revision: '3',
      image: 'img:v1',
    })
    expect(await aws.getParameter('name')).toBe('steady')
    expect(await aws.describeImages('repo', 'sha256:abc')).toEqual(['v1'])
  })

  it('returns null when the task image or the parameter or the image is missing', async () => {
    const missingImage = clients(
      async () => ({
        taskDefinition: { revision: 3, containerDefinitions: [{ name: 'sanitize' }] },
      }),
      async () => {
        const error = new Error('missing')
        error.name = 'ImageNotFoundException'
        throw error
      },
      async () => {
        const error = new Error('missing')
        error.name = 'ParameterNotFound'
        throw error
      },
    )
    expect(await missingImage.describeTaskDefinition('quiver-sanitize')).toBeNull()
    expect(await missingImage.getParameter('name')).toBeNull()
    expect(await missingImage.describeImages('repo', 'sha256:abc')).toBeNull()

    const empty = clients(
      async () => ({
        taskDefinition: { containerDefinitions: [{ name: 'sanitize', image: '' }] },
      }),
      async () => ({ imageDetails: [{}] }),
      async () => ({ Parameter: {} }),
    )
    expect(await empty.describeTaskDefinition('quiver-sanitize')).toBeNull()
    expect(await empty.getParameter('name')).toBeNull()
    expect(await empty.describeImages('repo', 'sha256:abc')).toEqual([])
  })

  it('rethrows a parameter or image error that is not a missing resource', async () => {
    const aws = clients(
      async () => ({ taskDefinition: { revision: 1, containerDefinitions: [] } }),
      async () => {
        throw new Error('ecr down')
      },
      async () => {
        throw new Error('ssm down')
      },
    )
    await expect(aws.getParameter('name')).rejects.toThrow(/ssm down/)
    await expect(aws.describeImages('repo', 'sha256:abc')).rejects.toThrow(/ecr down/)
  })
})
