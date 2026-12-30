const { get, set, remove } = require('./firebase');
const pathFor = id => `userStates/${id}`;
async function getState(id) { return get(pathFor(id), null); }
async function setState(id, state) { return set(pathFor(id), state); }
async function clearState(id) { return remove(pathFor(id)); }
module.exports = { getState, setState, clearState };
