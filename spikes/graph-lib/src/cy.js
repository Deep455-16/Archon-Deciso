import cytoscape from 'cytoscape';
cytoscape({ container: document.getElementById('cy'), elements:[{data:{id:'a'}},{data:{id:'b'}},{data:{id:'e',source:'a',target:'b'}}], layout:{name:'grid'}});
