import { runChecks } from '../../formal-verification/check.mjs'
runChecks(import.meta.dirname, [
    ['scope.cfg', 'Scope.tla', 'holds'],
    ['foreign.cfg', 'Scope.tla', 'OwnerOnly'],
    ['stale.cfg', 'Scope.tla', 'CurrentOnly'],
    ['unlisted.cfg', 'Scope.tla', 'ListedOnly'],
    ['witness.cfg', 'Scope.tla', 'NoDispatch']
])
