import { computed } from 'vue'
import { contextKey, fieldKey, presetInputs, supportedParameters } from '../request-runner/request.js'
import { preferredRelatedChoice } from './mappings.js'
import { createRelatedDrafts } from './drafts.js'

export function useRelatedTargets(current, { targetsFor, sourcesFor, createDraft, valuesFor }) {
  const draftFor = createRelatedDrafts()

  return computed(() => {
    const { operation, session } = current.value ?? {}
    const result = session?.result
    if (!result) return []

    const selected = result.selectedPath
      ? targetsFor(operation, result) : []
    const selectedByTarget = new Map(selected.map(target => [target.key, target.candidates]))

    return targetsFor(operation, { ...result, selectedPath: undefined }).map(target => {
      const destination = target.operation
      const values = valuesFor(destination)
      const sourceParameters = supportedParameters(destination).filter(parameter =>
        (parameter.required || parameter.in === 'path') &&
        !values.has(contextKey(parameter)) &&
        sourcesFor(destination, parameter.in, parameter.name).length > 0
      )
      const candidates = target.candidates.filter(choice =>
        choice.location === 'body' ||
        !values.has(contextKey({ in: choice.location, name: choice.name }))
      )

      const draft = createDraft(destination)
      const drafts = draftFor(result, target.key)
      const selectedCandidates = selectedByTarget.get(target.key) ?? []
      const required = supportedParameters(destination).filter(parameter =>
        parameter.required || parameter.in === 'path'
      )
      const hasBody = Boolean(destination.resolve?.(destination.requestBody)?.required ?? destination.requestBody?.required)
      const total = required.length + Number(hasBody)
      let filled = required.filter(parameter => {
        const key = contextKey(parameter)
        if (values.has(key)) return isFilled(values.get(key))
        const matches = choice => choice.location === parameter.in && choice.name === parameter.name
        const picked = preferredRelatedChoice(candidates.filter(matches), selectedCandidates.filter(matches))
        const edited = drafts[JSON.stringify([parameter.in, parameter.name])]
        return isFilled(edited ?? picked?.value ?? draft.fields[fieldKey(parameter)])
      }).length
      if (hasBody && (draft.body?.trim() || selectedCandidates.some(choice => choice.location === 'body' && choice.name == null))) filled++

      return {
        ...target,
        drafts,
        readiness: result.selectedPath ? { filled, total } : null,
        presetInputs: presetInputs(destination, draft.body, values),
        sourceParameters,
        selectedCandidates,
        candidates,
      }
    }).sort((a, b) =>
      completion(b.readiness) - completion(a.readiness) ||
      Number(b.preferred) - Number(a.preferred) ||
      Number(Boolean(a.operation.deprecated)) - Number(Boolean(b.operation.deprecated)))
  })
}

function isFilled(value) {
  return value !== undefined && value !== null && value !== ''
}

function completion(readiness) {
  return readiness ? (readiness.total ? readiness.filled / readiness.total : 1) : 0
}
