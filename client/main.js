import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';

const ui = id => document.getElementById(id);
const setStatus = value => { ui('status').textContent = value; };
const firebaseConfig = await fetch('/config').then(response => response.json());
const auth = getAuth(initializeApp(firebaseConfig));
let user;
let pendingUpload;

async function api(path, options = {}, owner = user) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: { ...options.headers, Authorization: 'Bearer ' + await owner.getIdToken() },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function jsonPost(value) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) };
}

async function showPosts(owner) {
  const posts = await api('posts', {}, owner);
  if (owner !== user) return;
  ui('posts').replaceChildren(...posts.map(post => {
    const article = document.createElement('article');
    const media = document.createElement(post.contentType.startsWith('video/') ? 'video' : 'img');
    media.src = post.mediaUrl;
    if (media instanceof HTMLVideoElement) media.controls = true;
    else media.alt = post.caption || 'Published photo';
    const caption = document.createElement('p');
    caption.textContent = post.caption;
    article.append(media, caption);
    return article;
  }));
}

ui('sign-in').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(error => setStatus(error.message));
ui('sign-out').onclick = () => signOut(auth).catch(error => setStatus(error.message));
onAuthStateChanged(auth, current => {
  user = current;
  pendingUpload = undefined;
  ui('sign-in').hidden = Boolean(user);
  for (const id of ['sign-out', 'composer', 'avatar', 'feed']) ui(id).hidden = !user;
  ui('posts').replaceChildren();
  if (user) showPosts(user).catch(error => setStatus(error.message));
});

ui('composer').elements.media.onchange = () => { pendingUpload = undefined; };
ui('composer').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const owner = user;
  const file = form.elements.media.files[0];
  const caption = form.elements.caption.value;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    if (!pendingUpload) {
      setStatus('Uploading media…');
      const grant = await api('media/presign', jsonPost({ contentType: file.type, size: file.size }), owner);
      const uploaded = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: file });
      if (!uploaded.ok) throw new Error('Storage rejected the upload. Try again.');
      if (owner !== user) return;
      pendingUpload = { uploadId: grant.uploadId, mediaUrl: grant.mediaUrl };
    }
    await api('posts', jsonPost({ ...pendingUpload, caption }), owner);
    if (owner !== user) return;
    pendingUpload = undefined;
    form.reset();
    setStatus('Post published.');
    await showPosts(owner);
  } catch (error) {
    setStatus(error.message);
  } finally {
    button.disabled = false;
  }
};

ui('avatar').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const { url } = await api('avatar', { method: 'POST', body: new FormData(form) });
    const image = document.createElement('img');
    image.src = url;
    image.alt = 'Uploaded avatar';
    image.width = 72;
    ui('status').replaceChildren('Avatar uploaded. ', image);
    form.reset();
  } catch (error) {
    setStatus(error.message);
  } finally {
    button.disabled = false;
  }
};
